package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const maxCommentLength = 2000

func (a *App) currentUserID(r *http.Request) (string, bool) {
	c, err := r.Cookie("session")
	if err != nil || c.Value == "" {
		return "", false
	}
	var uid string
	err = a.db.QueryRow(r.Context(), `SELECT s.user_id FROM sessions s WHERE s.id=$1 AND s.expires_at>now()`, c.Value).Scan(&uid)
	if err != nil {
		return "", false
	}
	return uid, true
}

func requireUser(a *App, w http.ResponseWriter, r *http.Request) (string, bool) {
	uid, ok := a.currentUserID(r)
	if !ok {
		writeError(w, 401, "请先登录")
		return "", false
	}
	return uid, true
}

func decodeJSONBody(w http.ResponseWriter, r *http.Request, dst any) bool {
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil || len(body) == 0 {
		writeError(w, 400, "请求体不能为空")
		return false
	}
	if err := json.Unmarshal(body, dst); err != nil {
		writeError(w, 400, "请求参数格式有误")
		return false
	}
	return true
}

const paperSelectCols = `p.id,c.name,c.code,t.name,p.exam_type,p.academic_year,p.semester,p.exam_date,p.title,p.file_url,p.source_url,p.author,p.is_formatted,p.file_type,p.ai_generated,p.exam_id`

func scanPaper(row interface{ Scan(...any) error }) (paper, error) {
	var x paper
	err := row.Scan(&x.ID, &x.Course, &x.Code, &x.Teacher, &x.ExamType, &x.AcademicYear, &x.Semester, &x.ExamDate, &x.Title, &x.FileURL, &x.SourceURL, &x.Author, &x.IsFormatted, &x.FileType, &x.AIGenerated, &x.ExamID)
	return x, err
}

func (a *App) getPaper(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := parseUUID(id); err != nil {
		writeError(w, 400, "试卷 ID 无效")
		return
	}
	row := a.db.QueryRow(r.Context(), `SELECT `+paperSelectCols+` FROM papers p JOIN courses c ON c.id=p.course_id LEFT JOIN teachers t ON t.id=p.teacher_id WHERE p.id=$1 AND p.status='published'`, id)
	x, err := scanPaper(row)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, 404, "试卷不存在")
		return
	}
	if err != nil {
		writeError(w, 500, "query failed")
		return
	}
	votes := a.paperVoteSummary(r, id)
	writeJSON(w, 200, map[string]any{"paper": x, "votes": votes})
}

func (a *App) paperVoteSummary(r *http.Request, paperID string) map[string]any {
	var likes, dislikes int
	_ = a.db.QueryRow(r.Context(), `SELECT count(*) FILTER (WHERE value=1), count(*) FILTER (WHERE value=-1) FROM paper_votes WHERE paper_id=$1`, paperID).Scan(&likes, &dislikes)
	my := 0
	if uid, ok := a.currentUserID(r); ok {
		_ = a.db.QueryRow(r.Context(), `SELECT value FROM paper_votes WHERE paper_id=$1 AND user_id=$2`, paperID, uid).Scan(&my)
	}
	return map[string]any{"likes": likes, "dislikes": dislikes, "my_vote": my}
}

func (a *App) getPaperVote(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := parseUUID(id); err != nil {
		writeError(w, 400, "试卷 ID 无效")
		return
	}
	writeJSON(w, 200, a.paperVoteSummary(r, id))
}

func (a *App) setPaperVote(w http.ResponseWriter, r *http.Request) {
	uid, ok := requireUser(a, w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if _, err := parseUUID(id); err != nil {
		writeError(w, 400, "试卷 ID 无效")
		return
	}
	var body struct {
		Value int `json:"value"`
	}
	if !decodeJSONBody(w, r, &body) {
		return
	}
	if body.Value != 1 && body.Value != -1 && body.Value != 0 {
		writeError(w, 400, "value 只能是 1、-1 或 0")
		return
	}
	var exists bool
	if err := a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM papers WHERE id=$1 AND status='published')`, id).Scan(&exists); err != nil || !exists {
		writeError(w, 404, "试卷不存在")
		return
	}
	if body.Value == 0 {
		if _, err := a.db.Exec(r.Context(), `DELETE FROM paper_votes WHERE paper_id=$1 AND user_id=$2`, id, uid); err != nil {
			writeError(w, 500, "操作失败")
			return
		}
	} else {
		if _, err := a.db.Exec(r.Context(), `INSERT INTO paper_votes(paper_id,user_id,value) VALUES($1,$2,$3) ON CONFLICT(paper_id,user_id) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, id, uid, body.Value); err != nil {
			writeError(w, 500, "操作失败")
			return
		}
	}
	writeJSON(w, 200, a.paperVoteSummary(r, id))
}

type examInfo struct {
	ID           string   `json:"id"`
	Course       string   `json:"course"`
	CourseCode   string   `json:"course_code"`
	ExamType     string   `json:"exam_type"`
	AcademicYear string   `json:"academic_year"`
	Semester     string   `json:"semester"`
	Average      *float64 `json:"average"`
	Count        int      `json:"count"`
	MyRating     int      `json:"my_rating"`
}

func (a *App) examSummary(r *http.Request, examID string) (examInfo, error) {
	var e examInfo
	err := a.db.QueryRow(r.Context(), `SELECT e.id,c.name,c.code,e.exam_type,e.academic_year,e.semester FROM exams e JOIN courses c ON c.id=e.course_id WHERE e.id=$1`, examID).Scan(&e.ID, &e.Course, &e.CourseCode, &e.ExamType, &e.AcademicYear, &e.Semester)
	if err != nil {
		return e, err
	}
	_ = a.db.QueryRow(r.Context(), `SELECT round(avg(score)::numeric,2)::float8, count(*) FROM exam_ratings WHERE exam_id=$1`, examID).Scan(&e.Average, &e.Count)
	if uid, ok := a.currentUserID(r); ok {
		_ = a.db.QueryRow(r.Context(), `SELECT score FROM exam_ratings WHERE exam_id=$1 AND user_id=$2`, examID, uid).Scan(&e.MyRating)
	}
	return e, nil
}

func (a *App) getExam(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := parseUUID(id); err != nil {
		writeError(w, 400, "考试 ID 无效")
		return
	}
	e, err := a.examSummary(r, id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, 404, "考试不存在")
		return
	}
	if err != nil {
		writeError(w, 500, "query failed")
		return
	}
	var comments int
	_ = a.db.QueryRow(r.Context(), `SELECT count(*) FROM exam_comments WHERE exam_id=$1`, id).Scan(&comments)
	writeJSON(w, 200, map[string]any{"id": e.ID, "course": e.Course, "course_code": e.CourseCode, "exam_type": e.ExamType, "academic_year": e.AcademicYear, "semester": e.Semester, "rating": map[string]any{"average": e.Average, "count": e.Count, "my_rating": e.MyRating}, "comments_count": comments})
}

func (a *App) getExamRatings(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := parseUUID(id); err != nil {
		writeError(w, 400, "考试 ID 无效")
		return
	}
	e, err := a.examSummary(r, id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, 404, "考试不存在")
		return
	}
	if err != nil {
		writeError(w, 500, "query failed")
		return
	}
	writeJSON(w, 200, map[string]any{"average": e.Average, "count": e.Count, "my_rating": e.MyRating})
}

func (a *App) setExamRating(w http.ResponseWriter, r *http.Request) {
	uid, ok := requireUser(a, w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if _, err := parseUUID(id); err != nil {
		writeError(w, 400, "考试 ID 无效")
		return
	}
	var body struct {
		Score int `json:"score"`
	}
	if !decodeJSONBody(w, r, &body) {
		return
	}
	if body.Score < 1 || body.Score > 5 {
		writeError(w, 400, "评分必须是 1 到 5")
		return
	}
	var exists bool
	if err := a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM exams WHERE id=$1)`, id).Scan(&exists); err != nil || !exists {
		writeError(w, 404, "考试不存在")
		return
	}
	if _, err := a.db.Exec(r.Context(), `INSERT INTO exam_ratings(exam_id,user_id,score) VALUES($1,$2,$3) ON CONFLICT(exam_id,user_id) DO UPDATE SET score=EXCLUDED.score, updated_at=now()`, id, uid, body.Score); err != nil {
		writeError(w, 500, "评分失败")
		return
	}
	e, err := a.examSummary(r, id)
	if err != nil {
		writeError(w, 500, "query failed")
		return
	}
	writeJSON(w, 200, map[string]any{"average": e.Average, "count": e.Count, "my_rating": e.MyRating})
}

type examComment struct {
	ID          string    `json:"id"`
	Content     string    `json:"content"`
	Author      *string   `json:"author"`
	DisplayName *string   `json:"display_name"`
	AvatarURL   *string   `json:"avatar_url"`
	IsMine      bool      `json:"is_mine"`
	CreatedAt   time.Time `json:"created_at"`
}

func (a *App) listExamComments(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := parseUUID(id); err != nil {
		writeError(w, 400, "考试 ID 无效")
		return
	}
	page, size := positiveInt(r.URL.Query().Get("page"), 1), positiveInt(r.URL.Query().Get("size"), 20)
	if size > 100 {
		size = 100
	}
	var total int
	if err := a.db.QueryRow(r.Context(), `SELECT count(*) FROM exam_comments WHERE exam_id=$1`, id).Scan(&total); err != nil {
		writeError(w, 500, "query failed")
		return
	}
	uid, _ := a.currentUserID(r)
	rows, err := a.db.Query(r.Context(), `SELECT cm.id,cm.content,COALESCE(u.username,u.display_name,'用户'),u.display_name,u.avatar_url,cm.created_at, (cm.user_id=$2::uuid) FROM exam_comments cm JOIN users u ON u.id=cm.user_id WHERE cm.exam_id=$1 ORDER BY cm.created_at DESC LIMIT $3 OFFSET $4`, id, uid, size, (page-1)*size)
	if err != nil {
		writeError(w, 500, "query failed")
		return
	}
	defer rows.Close()
	items := []examComment{}
	for rows.Next() {
		var c examComment
		if err := rows.Scan(&c.ID, &c.Content, &c.Author, &c.DisplayName, &c.AvatarURL, &c.CreatedAt, &c.IsMine); err == nil {
			items = append(items, c)
		}
	}
	writeJSON(w, 200, map[string]any{"items": items, "page": page, "size": size, "total": total, "pages": (total + size - 1) / size})
}

func (a *App) createExamComment(w http.ResponseWriter, r *http.Request) {
	uid, ok := requireUser(a, w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if _, err := parseUUID(id); err != nil {
		writeError(w, 400, "考试 ID 无效")
		return
	}
	var body struct {
		Content string `json:"content"`
	}
	if !decodeJSONBody(w, r, &body) {
		return
	}
	content := strings.TrimSpace(body.Content)
	if content == "" || len([]rune(content)) > maxCommentLength {
		writeError(w, 400, "评论长度需在 1 到 2000 字之间")
		return
	}
	var exists bool
	if err := a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM exams WHERE id=$1)`, id).Scan(&exists); err != nil || !exists {
		writeError(w, 404, "考试不存在")
		return
	}
	var c examComment
	err := a.db.QueryRow(r.Context(), `WITH ins AS (INSERT INTO exam_comments(exam_id,user_id,content) VALUES($1,$2,$3) RETURNING id,user_id,content,created_at) SELECT i.id,i.content,COALESCE(u.username,u.display_name,'用户'),u.display_name,u.avatar_url,i.created_at,true FROM ins i JOIN users u ON u.id=i.user_id`, id, uid, content).Scan(&c.ID, &c.Content, &c.Author, &c.DisplayName, &c.AvatarURL, &c.CreatedAt, &c.IsMine)
	if err != nil {
		writeError(w, 500, "评论失败")
		return
	}
	writeJSON(w, 201, c)
}

func parseUUID(s string) (string, error) {
	s = strings.TrimSpace(strings.ToLower(s))
	if len(s) != 36 || s[8] != '-' || s[13] != '-' || s[18] != '-' || s[23] != '-' {
		return "", errors.New("invalid uuid")
	}
	for i, r := range s {
		if i == 8 || i == 13 || i == 18 || i == 23 {
			continue
		}
		if !((r >= '0' && r <= '9') || (r >= 'a' && r <= 'f')) {
			return "", errors.New("invalid uuid")
		}
	}
	return s, nil
}
