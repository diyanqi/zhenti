package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type App struct {
	db      *pgxpool.Pool
	storage *pgStorage
}
type oidcUser struct {
	Sub               string `json:"sub"`
	PreferredUsername string `json:"preferred_username"`
	Name              string `json:"name"`
	Picture           string `json:"picture"`
}
type paper struct {
	ID           string     `json:"id"`
	Course       string     `json:"course"`
	Code         string     `json:"course_code"`
	Teacher      *string    `json:"teacher,omitempty"`
	ExamType     string     `json:"exam_type"`
	AcademicYear string     `json:"academic_year"`
	Semester     string     `json:"semester"`
	ExamDate     *time.Time `json:"exam_date,omitempty"`
	Title        *string    `json:"title,omitempty"`
	FileURL      string     `json:"file_url"`
	SourceURL    *string    `json:"source_url,omitempty"`
	Author       *string    `json:"author,omitempty"`
	IsFormatted  bool       `json:"is_formatted"`
	FileType     string     `json:"file_type"`
	AIGenerated  bool       `json:"ai_generated"`
	ExamID       *string    `json:"exam_id,omitempty"`
}

func main() {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		log.Fatal("DATABASE_URL is required")
	}
	db, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	a := &App{db: db}
	a.storage = newPGStorage(a)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", a.health)
	mux.HandleFunc("GET /api/papers", a.listPapers)
	mux.HandleFunc("GET /api/papers/{id}", a.getPaper)
	mux.HandleFunc("GET /api/papers/{id}/vote", a.getPaperVote)
	mux.HandleFunc("POST /api/papers/{id}/vote", a.setPaperVote)
	mux.HandleFunc("POST /api/papers/upload", a.uploadPaperVersion)
	mux.HandleFunc("GET /api/storage/status", a.storageStatus)
	mux.HandleFunc("GET /files/{key...}", a.downloadFile)
	mux.HandleFunc("GET /api/auth/cc98", a.cc98Login)
	mux.HandleFunc("GET /api/auth/cc98/callback", a.cc98Callback)
	mux.HandleFunc("GET /api/me", a.me)
	mux.HandleFunc("GET /api/exams/{id}", a.getExam)
	mux.HandleFunc("GET /api/exams/{id}/ratings", a.getExamRatings)
	mux.HandleFunc("POST /api/exams/{id}/ratings", a.setExamRating)
	mux.HandleFunc("GET /api/exams/{id}/comments", a.listExamComments)
	mux.HandleFunc("POST /api/exams/{id}/comments", a.createExamComment)
	mux.HandleFunc("POST /api/auth/logout", a.logout)
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	server := &http.Server{Addr: ":" + port, Handler: logging(cors(securityHeaders(mux))), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second}
	log.Println("api listening on :" + port)
	log.Fatal(server.ListenAndServe())
}
func (a *App) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]string{"status": "ok"})
}
func (a *App) listPapers(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page, size := positiveInt(q.Get("page"), 1), positiveInt(q.Get("size"), 20)
	if size > 100 {
		size = 100
	}
	offset := (page - 1) * size
	search, typ, year, course := strings.TrimSpace(q.Get("q")), q.Get("type"), q.Get("year"), q.Get("course")
	where := []string{"p.status='published'"}
	args := []any{}
	n := 1
	if search != "" {
		where = append(where, fmt.Sprintf("(p.title ILIKE $%d OR c.name ILIKE $%d OR c.code ILIKE $%d OR t.name ILIKE $%d)", n, n, n, n))
		args = append(args, "%"+search+"%")
		n++
	}
	if typ != "" {
		where = append(where, fmt.Sprintf("p.exam_type=$%d", n))
		args = append(args, typ)
		n++
	}
	if year != "" {
		where = append(where, fmt.Sprintf("p.academic_year=$%d", n))
		args = append(args, year)
		n++
	}
	if course != "" {
		where = append(where, fmt.Sprintf("p.course_id=$%d", n))
		args = append(args, course)
		n++
	}
	base := strings.Join(where, " AND ")
	var total int
	if err := a.db.QueryRow(r.Context(), "SELECT count(*) FROM papers p JOIN courses c ON c.id=p.course_id LEFT JOIN teachers t ON t.id=p.teacher_id WHERE "+base, args...).Scan(&total); err != nil {
		writeError(w, 500, "query failed")
		return
	}
	args = append(args, size, offset)
	rows, err := a.db.Query(r.Context(), "SELECT "+paperSelectCols+" FROM papers p JOIN courses c ON c.id=p.course_id LEFT JOIN teachers t ON t.id=p.teacher_id WHERE "+base+fmt.Sprintf(" ORDER BY p.created_at DESC LIMIT $%d OFFSET $%d", n, n+1), args...)
	if err != nil {
		writeError(w, 500, "query failed")
		return
	}
	defer rows.Close()
	items := []paper{}
	for rows.Next() {
		if x, err := scanPaper(rows); err == nil {
			items = append(items, x)
		}
	}
	writeJSON(w, 200, map[string]any{"items": items, "page": page, "size": size, "total": total, "pages": (total + size - 1) / size})
}
func (a *App) cc98Login(w http.ResponseWriter, r *http.Request) {
	if os.Getenv("CC98_CLIENT_ID") == "" {
		writeError(w, 500, "CC98_CLIENT_ID is required")
		return
	}
	state, verifier := randomString(32), randomString(48)
	http.SetCookie(w, &http.Cookie{Name: "cc98_oauth", Value: state + "." + verifier, Path: "/", HttpOnly: true, Secure: secureCookie(), SameSite: http.SameSiteLaxMode, MaxAge: 600})
	sum := sha256.Sum256([]byte(verifier))
	p := url.Values{"client_id": {os.Getenv("CC98_CLIENT_ID")}, "redirect_uri": {callbackURL(r)}, "response_type": {"code"}, "scope": {"openid profile"}, "state": {state}, "code_challenge": {base64.RawURLEncoding.EncodeToString(sum[:])}, "code_challenge_method": {"S256"}}
	http.Redirect(w, r, "https://openid.cc98.org/connect/authorize?"+p.Encode(), 302)
}
func (a *App) cc98Callback(w http.ResponseWriter, r *http.Request) {
	c, e := r.Cookie("cc98_oauth")
	state := r.URL.Query().Get("state")
	if e != nil || state == "" || !strings.HasPrefix(c.Value, state+".") {
		writeError(w, 400, "invalid oauth state")
		return
	}
	parts := strings.SplitN(c.Value, ".", 2)
	if len(parts) != 2 || r.URL.Query().Get("code") == "" {
		writeError(w, 400, "missing authorization code")
		return
	}
	form := url.Values{"grant_type": {"authorization_code"}, "code": {r.URL.Query().Get("code")}, "redirect_uri": {callbackURL(r)}, "client_id": {os.Getenv("CC98_CLIENT_ID")}, "client_secret": {os.Getenv("CC98_CLIENT_SECRET")}, "code_verifier": {parts[1]}}
	req, _ := http.NewRequestWithContext(r.Context(), "POST", "https://openid.cc98.org/connect/token", strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, e := http.DefaultClient.Do(req)
	if e != nil || resp.StatusCode/100 != 2 {
		writeError(w, 502, "oauth token exchange failed")
		return
	}
	defer resp.Body.Close()
	var tok struct {
		AccessToken string `json:"access_token"`
	}
	if json.NewDecoder(resp.Body).Decode(&tok) != nil || tok.AccessToken == "" {
		writeError(w, 502, "invalid token response")
		return
	}
	ur, _ := http.NewRequestWithContext(r.Context(), "GET", "https://openid.cc98.org/connect/userinfo", nil)
	ur.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	ursp, e := http.DefaultClient.Do(ur)
	if e != nil || ursp.StatusCode/100 != 2 {
		writeError(w, 502, "userinfo request failed")
		return
	}
	defer ursp.Body.Close()
	var u oidcUser
	if json.NewDecoder(ursp.Body).Decode(&u) != nil || u.Sub == "" {
		writeError(w, 502, "invalid userinfo response")
		return
	}
	var uid string
	err := a.db.QueryRow(r.Context(), `INSERT INTO users(school_id,openid_provider,openid_subject,username,display_name,avatar_url) SELECT id,'cc98',$1,$2,$3,$4 FROM schools WHERE slug='zju' ON CONFLICT(openid_provider,openid_subject) DO UPDATE SET username=EXCLUDED.username,display_name=EXCLUDED.display_name,avatar_url=EXCLUDED.avatar_url RETURNING id`, u.Sub, u.PreferredUsername, u.Name, u.Picture).Scan(&uid)
	if err != nil {
		writeError(w, 500, "user persistence failed")
		return
	}
	sid := randomString(32)
	_, err = a.db.Exec(r.Context(), `INSERT INTO sessions(id,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')`, sid, uid)
	if err != nil {
		writeError(w, 500, "session creation failed")
		return
	}
	http.SetCookie(w, &http.Cookie{Name: "cc98_oauth", Value: "", Path: "/", MaxAge: -1})
	http.SetCookie(w, &http.Cookie{Name: "session", Value: sid, Path: "/", HttpOnly: true, Secure: secureCookie(), SameSite: sessionSameSite(), MaxAge: 604800})
	redirect := os.Getenv("WEB_BASE_URL")
	if redirect == "" {
		redirect = "/"
	}
	http.Redirect(w, r, redirect, 302)
}
func (a *App) me(w http.ResponseWriter, r *http.Request) {
	sid, e := r.Cookie("session")
	if e != nil {
		writeJSON(w, 200, nil)
		return
	}
	var u struct{ ID, Username, DisplayName, AvatarURL, Role string }
	e = a.db.QueryRow(r.Context(), `SELECT u.id,u.username,u.display_name,u.avatar_url,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.expires_at>now()`, sid.Value).Scan(&u.ID, &u.Username, &u.DisplayName, &u.AvatarURL, &u.Role)
	if e != nil {
		writeJSON(w, 200, nil)
		return
	}
	writeJSON(w, 200, u)
}
func (a *App) logout(w http.ResponseWriter, r *http.Request) {
	if c, e := r.Cookie("session"); e == nil {
		a.db.Exec(r.Context(), "DELETE FROM sessions WHERE id=$1", c.Value)
	}
	http.SetCookie(w, &http.Cookie{Name: "session", Value: "", Path: "/", MaxAge: -1})
	w.WriteHeader(204)
}
func callbackURL(r *http.Request) string {
	if x := os.Getenv("CC98_REDIRECT_URL"); x != "" {
		return x
	}
	proto := r.Header.Get("X-Forwarded-Proto")
	if proto == "" {
		proto = "http"
	}
	return proto + "://" + r.Host + "/api/auth/cc98/callback"
}
func secureCookie() bool { return os.Getenv("COOKIE_SECURE") == "true" }
func sessionSameSite() http.SameSite {
	switch strings.ToLower(os.Getenv("COOKIE_SAMESITE")) {
	case "none":
		return http.SameSiteNoneMode
	case "strict":
		return http.SameSiteStrictMode
	default:
		return http.SameSiteLaxMode
	}
}
func allowedOrigins() map[string]bool {
	raw := os.Getenv("CORS_ALLOWED_ORIGINS")
	if raw == "" {
		raw = "https://chashijuan.infvar.com,http://localhost:5173,http://127.0.0.1:5173"
	}
	out := map[string]bool{}
	for _, origin := range strings.Split(raw, ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			out[origin] = true
		}
	}
	return out
}
func cors(next http.Handler) http.Handler {
	origins := allowedOrigins()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && origins[origin] {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Accept, X-Client-FP")
			w.Header().Set("Access-Control-Max-Age", "86400")
			w.Header().Add("Vary", "Origin")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
func randomString(n int) string {
	b := make([]byte, n)
	if _, e := rand.Read(b); e != nil {
		panic(e)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}
func positiveInt(s string, d int) int {
	v, e := strconv.Atoi(s)
	if e != nil || v < 1 {
		return d
	}
	return v
}
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}
func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		next.ServeHTTP(w, r)
	})
}
func logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { next.ServeHTTP(w, r) })
}
