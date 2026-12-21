package main

import (
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

var errNoRows = pgx.ErrNoRows

const maxUploadBytes = 64 << 20

func fileTypeFor(name, contentType string) string {
	ext := strings.ToLower(filepath.Ext(name))
	ct := strings.ToLower(contentType)
	switch {
	case ext == ".pdf" || strings.Contains(ct, "pdf"):
		return "pdf"
	case ext == ".png" || ext == ".jpg" || ext == ".jpeg" || ext == ".webp" || ext == ".gif" || ext == ".bmp" || ext == ".heic" || strings.HasPrefix(ct, "image/"):
		return "image"
	case ext == ".doc" || ext == ".docx" || ext == ".rtf" || strings.Contains(ct, "word"):
		return "word"
	case ext == ".ppt" || ext == ".pptx" || strings.Contains(ct, "presentation"):
		return "ppt"
	case ext == ".xls" || ext == ".xlsx" || ext == ".csv" || strings.Contains(ct, "spreadsheet"):
		return "excel"
	case ext == ".txt" || ext == ".md" || strings.HasPrefix(ct, "text/"):
		return "text"
	case ext == ".zip" || ext == ".rar" || ext == ".7z" || ext == ".tar" || ext == ".gz":
		return "archive"
	default:
		return "other"
	}
}

func uploadContentType(ft string) string {
	switch ft {
	case "pdf":
		return "application/pdf"
	case "image":
		return "image/*"
	case "text":
		return "text/plain"
	default:
		return "application/octet-stream"
	}
}

func (a *App) storageStatus(w http.ResponseWriter, r *http.Request) {
	uid, ok := requireUser(a, w, r)
	if !ok {
		return
	}
	var role string
	_ = a.db.QueryRow(r.Context(), `SELECT role FROM users WHERE id=$1`, uid).Scan(&role)
	if role != "admin" && role != "editor" {
		writeError(w, 403, "需要管理员权限")
		return
	}
	writeJSON(w, 200, map[string]any{"backends": a.storage.Status(r.Context()), "replicas": a.storage.replicas})
}

// uploadPaperVersion accepts multipart/form-data and creates a new paper
// version (including a file stored in the multi-backend storage pool).
func (a *App) uploadPaperVersion(w http.ResponseWriter, r *http.Request) {
	uid, ok := requireUser(a, w, r)
	if !ok {
		return
	}
	if len(a.storage.backends) == 0 {
		writeError(w, 503, "尚未配置文件存储")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxUploadBytes+1<<20)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeError(w, 400, "上传文件过大或表单格式有误")
		return
	}
	course := strings.TrimSpace(r.FormValue("course"))
	examType := strings.TrimSpace(r.FormValue("exam_type"))
	academicYear := strings.TrimSpace(r.FormValue("academic_year"))
	semester := strings.TrimSpace(r.FormValue("semester"))
	if course == "" || academicYear == "" || semester == "" {
		writeError(w, 400, "course、academic_year、semester 为必填项")
		return
	}
	switch examType {
	case "quiz", "midterm", "final", "other":
	default:
		examType = "other"
	}
	switch semester {
	case "spring", "summer", "autumn", "winter", "unknown":
	default:
		semester = "unknown"
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, 400, "缺少 file 字段")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxUploadBytes+1))
	if err != nil || len(data) == 0 || len(data) > maxUploadBytes {
		writeError(w, 400, "文件为空或超过 64MB")
		return
	}

	courseCode := strings.TrimSpace(r.FormValue("course_code"))
	teacherName := strings.TrimSpace(r.FormValue("teacher"))
	title := strings.TrimSpace(r.FormValue("title"))
	author := strings.TrimSpace(r.FormValue("author"))
	sourceURL := strings.TrimSpace(r.FormValue("source_url"))
	isFormatted, _ := strconv.ParseBool(strings.TrimSpace(r.FormValue("is_formatted")))
	aiGenerated, _ := strconv.ParseBool(strings.TrimSpace(r.FormValue("ai_generated")))
	ft := fileTypeFor(header.Filename, header.Header.Get("Content-Type"))

	ctx := r.Context()
	var schoolID string
	if err := a.db.QueryRow(ctx, `SELECT id FROM schools WHERE slug='zju'`).Scan(&schoolID); err != nil {
		writeError(w, 500, "学校数据缺失")
		return
	}

	var courseID string
	err = a.db.QueryRow(ctx, `SELECT id FROM courses WHERE school_id=$1 AND name=$2 LIMIT 1`, schoolID, course).Scan(&courseID)
	if errors.Is(err, errNoRows) {
		err = a.db.QueryRow(ctx, `INSERT INTO courses(school_id,code,name) VALUES($1,$2,$3) RETURNING id`, schoolID, nullable(courseCode), course).Scan(&courseID)
		if err != nil {
			// 可能是 code 已存在，回查一次
			_ = a.db.QueryRow(ctx, `SELECT id FROM courses WHERE school_id=$1 AND code=$2`, schoolID, courseCode).Scan(&courseID)
		}
	}
	if err != nil || courseID == "" {
		writeError(w, 500, "课程创建失败")
		return
	}

	var teacherID *string
	if teacherName != "" {
		var tid string
		err := a.db.QueryRow(ctx, `SELECT id FROM teachers WHERE school_id=$1 AND name=$2`, schoolID, teacherName).Scan(&tid)
		if errors.Is(err, errNoRows) {
			err = a.db.QueryRow(ctx, `INSERT INTO teachers(school_id,name) VALUES($1,$2) RETURNING id`, schoolID, teacherName).Scan(&tid)
		}
		if err == nil {
			teacherID = &tid
		}
	}

	var examID string
	if err := a.db.QueryRow(ctx, `INSERT INTO exams(school_id,course_id,exam_type,academic_year,semester) VALUES($1,$2,$3,$4,$5) ON CONFLICT(school_id,course_id,exam_type,academic_year,semester) DO UPDATE SET school_id=EXCLUDED.school_id RETURNING id`, schoolID, courseID, examType, academicYear, semester).Scan(&examID); err != nil {
		writeError(w, 500, "考试创建失败")
		return
	}

	var paperID string
	if err := a.db.QueryRow(ctx, `SELECT gen_random_uuid()::text`).Scan(&paperID); err != nil {
		writeError(w, 500, "ID 生成失败")
		return
	}
	ext := strings.ToLower(filepath.Ext(header.Filename))
	if len(ext) > 10 {
		ext = ""
	}
	var titlePtr, authorPtr, sourcePtr *string
	if title != "" {
		titlePtr = &title
	}
	if author != "" {
		authorPtr = &author
	}
	if sourceURL != "" {
		sourcePtr = &sourceURL
	}
	_, err = a.db.Exec(ctx, `INSERT INTO papers(id,school_id,course_id,teacher_id,exam_id,exam_type,academic_year,semester,title,file_url,source_url,author,is_formatted,file_type,ai_generated,uploader_id,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'',$10,$11,$12,$13,$14,$15,'published')`, paperID, schoolID, courseID, teacherID, examID, examType, academicYear, semester, titlePtr, sourcePtr, authorPtr, isFormatted, ft, aiGenerated, uid)
	if err != nil {
		writeError(w, 500, "试卷记录保存失败")
		return
	}
	primary, replicas, err := a.storage.Store(ctx, paperID, ext, uploadContentType(ft), data)
	if err != nil {
		_, _ = a.db.Exec(ctx, `DELETE FROM papers WHERE id=$1`, paperID)
		writeError(w, 502, "文件上传失败："+err.Error())
		return
	}
	if _, err := a.db.Exec(ctx, `UPDATE papers SET file_url=$1 WHERE id=$2`, primary.URL, paperID); err != nil {
		writeError(w, 500, "文件地址保存失败")
		return
	}
	row := a.db.QueryRow(ctx, `SELECT `+paperSelectCols+` FROM papers p JOIN courses c ON c.id=p.course_id LEFT JOIN teachers t ON t.id=p.teacher_id WHERE p.id=$1`, paperID)
	x, err := scanPaper(row)
	if err != nil {
		writeError(w, 500, "query failed")
		return
	}
	writeJSON(w, 201, map[string]any{"paper": x, "storage": map[string]any{"primary": primary, "replicas": replicas}})
}

func (a *App) downloadFile(w http.ResponseWriter, r *http.Request) {
	key := strings.TrimPrefix(r.PathValue("key"), "/")
	if key == "" || strings.Contains(key, "..") {
		writeError(w, 404, "文件不存在")
		return
	}
	resp, _, err := a.storage.Download(r.Context(), key)
	if err != nil {
		writeError(w, 404, "文件不存在")
		return
	}
	defer resp.Body.Close()
	if ct := resp.Header.Get("Content-Type"); ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	if cl := resp.Header.Get("Content-Length"); cl != "" {
		w.Header().Set("Content-Length", cl)
	}
	if cr := resp.Header.Get("Content-Range"); cr != "" {
		w.Header().Set("Content-Range", cr)
	}
	if w.Header().Get("Content-Type") == "" {
		w.Header().Set("Content-Type", "application/octet-stream")
	}
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("Content-Disposition", "inline")
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
