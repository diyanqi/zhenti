package main

import (
	"bytes"
	"context"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const defaultStorageQuota = 10 << 30 // Backblaze B2 免费额度 10 GiB

type storageBackend struct {
	Name          string `json:"name"`
	KeyID         string `json:"key_id"`
	AppKey        string `json:"app_key"`
	BucketID      string `json:"bucket_id"`
	BucketName    string `json:"bucket_name"`
	PublicBaseURL string `json:"public_base_url"`
	APIBaseURL    string `json:"api_base_url"`
	QuotaBytes    int64  `json:"quota_bytes"`
}

type storageFailure struct {
	count int
	until time.Time
	last  string
}

type storageObject struct {
	Backend string `json:"backend"`
	Key     string `json:"key"`
	URL     string `json:"url"`
	Size    int64  `json:"size_bytes"`
	SHA256  string `json:"sha256"`
	Role    string `json:"role"`
}

// pgStorage is the DB-backed storage manager used by the API.
type pgStorage struct {
	app        *App
	backends   []*storageBackend
	mu         sync.Mutex
	next       int
	failures   map[string]*storageFailure
	replicas   int
	httpClient *http.Client
	usage      map[string]int64
	usageAt    time.Time
}

func loadStorageConfig() ([]*storageBackend, int) {
	var backends []*storageBackend
	raw := strings.TrimSpace(os.Getenv("STORAGE_BACKENDS"))
	if raw != "" {
		if err := json.Unmarshal([]byte(raw), &backends); err != nil {
			return nil, 1
		}
	}
	if len(backends) == 0 {
		keyID, appKey := os.Getenv("B2_KEY_ID"), os.Getenv("B2_APPLICATION_KEY")
		bucketID, bucketName := os.Getenv("B2_BUCKET_ID"), os.Getenv("B2_BUCKET_NAME")
		if keyID != "" && appKey != "" && bucketID != "" {
			backends = append(backends, &storageBackend{
				Name:          "b2-default",
				KeyID:         keyID,
				AppKey:        appKey,
				BucketID:      bucketID,
				BucketName:    bucketName,
				PublicBaseURL: strings.TrimRight(os.Getenv("B2_PUBLIC_URL"), "/"),
				APIBaseURL:    strings.TrimRight(os.Getenv("B2_API_URL"), "/"),
			})
		}
	}
	var quota int64 = defaultStorageQuota
	if v, err := strconv.ParseInt(strings.TrimSpace(os.Getenv("STORAGE_QUOTA_BYTES")), 10, 64); err == nil && v > 0 {
		quota = v
	}
	clean := backends[:0]
	seen := map[string]bool{}
	for _, b := range backends {
		if b == nil || b.KeyID == "" || b.AppKey == "" || b.BucketID == "" || b.BucketName == "" {
			continue
		}
		if b.Name == "" {
			b.Name = "b2-" + b.BucketName
		}
		if seen[b.Name] {
			continue
		}
		seen[b.Name] = true
		if b.APIBaseURL == "" {
			b.APIBaseURL = "https://api.backblazeb2.com"
		}
		b.APIBaseURL = strings.TrimRight(b.APIBaseURL, "/")
		if b.PublicBaseURL == "" {
			b.PublicBaseURL = "https://f001.backblazeb2.com/file/" + url.PathEscape(b.BucketName)
		}
		b.PublicBaseURL = strings.TrimRight(b.PublicBaseURL, "/")
		if b.QuotaBytes <= 0 {
			b.QuotaBytes = quota
		}
		clean = append(clean, b)
	}
	replicas := 2
	if v, err := strconv.Atoi(strings.TrimSpace(os.Getenv("STORAGE_REPLICAS"))); err == nil {
		replicas = v
	}
	if replicas < 1 {
		replicas = 1
	}
	return clean, replicas
}

func newPGStorage(app *App) *pgStorage {
	backends, replicas := loadStorageConfig()
	return &pgStorage{
		app:        app,
		backends:   backends,
		failures:   map[string]*storageFailure{},
		replicas:   replicas,
		httpClient: &http.Client{Timeout: 120 * time.Second, Transport: &http.Transport{Proxy: nil}},
		usage:      map[string]int64{},
	}
}

func (s *pgStorage) refreshUsage(ctx context.Context, force bool) map[string]int64 {
	s.mu.Lock()
	if !force && time.Since(s.usageAt) < 30*time.Second {
		out := make(map[string]int64, len(s.usage))
		for k, v := range s.usage {
			out[k] = v
		}
		s.mu.Unlock()
		return out
	}
	s.mu.Unlock()
	usage := map[string]int64{}
	rows, err := s.app.db.Query(ctx, `SELECT backend_name, COALESCE(SUM(size_bytes),0)::bigint FROM storage_objects GROUP BY backend_name`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var name string
			var total int64
			if rows.Scan(&name, &total) == nil {
				usage[name] = total
			}
		}
	}
	s.mu.Lock()
	s.usage = usage
	s.usageAt = time.Now()
	out := make(map[string]int64, len(usage))
	for k, v := range usage {
		out[k] = v
	}
	s.mu.Unlock()
	return out
}

func (s *pgStorage) eligibleOrder(exclude map[string]bool, size int64) []*storageBackend {
	usage := s.refreshUsage(context.Background(), false)
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	n := len(s.backends)
	if n == 0 {
		return nil
	}
	order := make([]*storageBackend, 0, n)
	for i := 0; i < n; i++ {
		b := s.backends[(s.next+i)%n]
		if exclude[b.Name] {
			continue
		}
		if f := s.failures[b.Name]; f != nil && f.count > 0 && now.Before(f.until) {
			continue
		}
		if usage[b.Name]+size > b.QuotaBytes {
			continue
		}
		order = append(order, b)
	}
	return order
}

func (s *pgStorage) markOK(name string, used int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.failures, name)
	if len(s.backends) > 0 {
		for i, b := range s.backends {
			if b.Name == name {
				s.next = (i + 1) % len(s.backends)
				break
			}
		}
	}
	_ = used
}

func (s *pgStorage) markFail(name string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f := s.failures[name]
	if f == nil {
		f = &storageFailure{}
		s.failures[name] = f
	}
	f.count++
	f.last = err.Error()
	backoff := time.Duration(30*f.count) * time.Second
	if backoff > 10*time.Minute {
		backoff = 10 * time.Minute
	}
	f.until = time.Now().Add(backoff)
}

type b2Auth struct {
	AuthorizationToken string `json:"authorizationToken"`
	APIURL             string `json:"apiUrl"`
	DownloadURL        string `json:"downloadUrl"`
}

func (s *pgStorage) b2Authorize(ctx context.Context, b *storageBackend) (*b2Auth, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", b.APIBaseURL+"/b2api/v2/b2_authorize_account", nil)
	if err != nil {
		return nil, err
	}
	req.SetBasicAuth(b.KeyID, b.AppKey)
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("b2 authorize %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	var auth b2Auth
	if err := json.NewDecoder(resp.Body).Decode(&auth); err != nil {
		return nil, err
	}
	if auth.AuthorizationToken == "" || auth.APIURL == "" {
		return nil, errors.New("b2 authorize: empty response")
	}
	return &auth, nil
}

func (s *pgStorage) b2Upload(ctx context.Context, b *storageBackend, objectKey string, data []byte, contentType string) error {
	auth, err := s.b2Authorize(ctx, b)
	if err != nil {
		return err
	}
	apiURL := strings.TrimRight(auth.APIURL, "/")
	payload, _ := json.Marshal(map[string]string{"bucketId": b.BucketID})
	req, err := http.NewRequestWithContext(ctx, "POST", apiURL+"/b2api/v2/b2_get_upload_url", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", auth.AuthorizationToken)
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("b2 get upload url %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	var up struct {
		UploadURL       string `json:"uploadUrl"`
		UploadAuthToken string `json:"authorizationToken"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&up); err != nil {
		return err
	}
	if up.UploadURL == "" || up.UploadAuthToken == "" {
		return errors.New("b2 get upload url: empty response")
	}
	uReq, err := http.NewRequestWithContext(ctx, "POST", up.UploadURL, bytes.NewReader(data))
	if err != nil {
		return err
	}
	sum := sha1.Sum(data)
	uReq.Header.Set("Authorization", up.UploadAuthToken)
	uReq.Header.Set("X-Bz-File-Name", url.PathEscape(objectKey))
	uReq.Header.Set("Content-Type", contentType)
	uReq.Header.Set("X-Bz-Content-Sha1", hex.EncodeToString(sum[:]))
	uReq.ContentLength = int64(len(data))
	uResp, err := s.httpClient.Do(uReq)
	if err != nil {
		return err
	}
	defer uResp.Body.Close()
	if uResp.StatusCode/100 != 2 {
		body, _ := io.ReadAll(io.LimitReader(uResp.Body, 512))
		return fmt.Errorf("b2 upload %d: %s", uResp.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

// Store uploads data to a round-robin-selected backend and replicates to
// additional backends (STORAGE_REPLICAS) when available. Failed backends are
// skipped temporarily with exponential backoff.
func (s *pgStorage) Store(ctx context.Context, paperID, ext, contentType string, data []byte) (primary storageObject, replicas []storageObject, err error) {
	if len(s.backends) == 0 {
		return primary, nil, errors.New("no storage backend configured")
	}
	size := int64(len(data))
	sum := sha256.Sum256(data)
	sumHex := hex.EncodeToString(sum[:])
	randSuffix := randomString(8)
	randSuffix = strings.NewReplacer("-", "", "_", "").Replace(randSuffix)
	objectKey := fmt.Sprintf("papers/%s/%s%s", paperID, randSuffix, ext)
	if len(sumHex) >= 16 {
		objectKey = fmt.Sprintf("papers/%s/%s-%s%s", paperID, sumHex[:16], randSuffix, ext)
	}

	tried := map[string]bool{}
	for len(tried) < len(s.backends) {
		if len(s.backends) == 0 {
			break
		}
		var order []*storageBackend
		order = s.eligibleOrder(tried, size)
		if len(order) == 0 {
			break
		}
		b := order[0]
		tried[b.Name] = true
		if err := s.b2Upload(ctx, b, objectKey, data, contentType); err != nil {
			s.markFail(b.Name, err)
			continue
		}
		s.markOK(b.Name, 0)
		obj := storageObject{Backend: b.Name, Key: objectKey, URL: b.PublicBaseURL + "/" + objectKey, Size: size, SHA256: sumHex, Role: "primary"}
		if err := s.recordObject(ctx, paperID, obj); err != nil {
			return obj, nil, err
		}
		primary = obj
		// replicate
		exclude := map[string]bool{b.Name: true}
		for len(replicas) < s.replicas-1 {
			repOrder := s.eligibleOrder(exclude, size)
			if len(repOrder) == 0 {
				break
			}
			rb := repOrder[0]
			exclude[rb.Name] = true
			if err := s.b2Upload(ctx, rb, objectKey, data, contentType); err != nil {
				s.markFail(rb.Name, err)
				continue
			}
			s.markOK(rb.Name, 0)
			rep := storageObject{Backend: rb.Name, Key: objectKey, URL: rb.PublicBaseURL + "/" + objectKey, Size: size, SHA256: sumHex, Role: "replica"}
			if err := s.recordObject(ctx, paperID, rep); err == nil {
				replicas = append(replicas, rep)
			}
		}
		return primary, replicas, nil
	}
	return primary, nil, errors.New("all storage backends failed or full")
}

func (s *pgStorage) recordObject(ctx context.Context, paperID string, o storageObject) error {
	_, err := s.app.db.Exec(ctx, `INSERT INTO storage_objects(paper_id,backend_name,object_key,url,size_bytes,sha256,role) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(backend_name,object_key) DO UPDATE SET url=EXCLUDED.url, size_bytes=EXCLUDED.size_bytes, role=EXCLUDED.role`, paperID, o.Backend, o.Key, o.URL, o.Size, o.SHA256, o.Role)
	if err == nil {
		s.mu.Lock()
		if s.usage != nil {
			s.usage[o.Backend] += o.Size
		}
		s.mu.Unlock()
	}
	return err
}

func (s *pgStorage) findBackend(name string) *storageBackend {
	for _, b := range s.backends {
		if b.Name == name {
			return b
		}
	}
	return nil
}

func escapeObjectKey(key string) string {
	parts := strings.Split(key, "/")
	for i, p := range parts {
		parts[i] = url.PathEscape(p)
	}
	return strings.Join(parts, "/")
}

// Download fetches a private bucket object via B2 Native API, trying the
// primary backend first then replicas. Caller must close the response body.
func (s *pgStorage) Download(ctx context.Context, objectKey string) (*http.Response, *storageBackend, error) {
	rows, err := s.app.db.Query(ctx, `SELECT backend_name FROM storage_objects WHERE object_key=$1 ORDER BY CASE role WHEN 'primary' THEN 0 ELSE 1 END, created_at`, objectKey)
	if err != nil {
		return nil, nil, err
	}
	var names []string
	for rows.Next() {
		var name string
		if rows.Scan(&name) == nil {
			names = append(names, name)
		}
	}
	rows.Close()
	if len(names) == 0 {
		return nil, nil, errors.New("object not found")
	}
	var lastErr error
	for _, name := range names {
		b := s.findBackend(name)
		if b == nil {
			continue
		}
		auth, err := s.b2Authorize(ctx, b)
		if err != nil {
			s.markFail(name, err)
			lastErr = err
			continue
		}
		u := strings.TrimRight(auth.DownloadURL, "/") + "/file/" + url.PathEscape(b.BucketName) + "/" + escapeObjectKey(objectKey)
		req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
		if err != nil {
			lastErr = err
			continue
		}
		req.Header.Set("Authorization", auth.AuthorizationToken)
		resp, err := s.httpClient.Do(req)
		if err != nil {
			s.markFail(name, err)
			lastErr = err
			continue
		}
		if resp.StatusCode/100 == 2 {
			return resp, b, nil
		}
		// drain nothing needed for small error; try next replica
		resp.Body.Close()
		lastErr = fmt.Errorf("b2 download %d", resp.StatusCode)
	}
	if lastErr == nil {
		lastErr = errors.New("no backend available")
	}
	return nil, nil, lastErr
}

func (s *pgStorage) Status(ctx context.Context) []map[string]any {
	usage := s.refreshUsage(ctx, true)
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]map[string]any, 0, len(s.backends))
	for _, b := range s.backends {
		item := map[string]any{
			"name":        b.Name,
			"bucket":      b.BucketName,
			"public_url":  b.PublicBaseURL,
			"quota_bytes": b.QuotaBytes,
			"used_bytes":  usage[b.Name],
			"healthy":     true,
		}
		if f := s.failures[b.Name]; f != nil && time.Now().Before(f.until) {
			item["healthy"] = false
			item["error"] = f.last
			item["retry_at"] = f.until.UTC().Format(time.RFC3339)
		}
		out = append(out, item)
	}
	return out
}
