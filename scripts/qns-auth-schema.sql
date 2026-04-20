-- ============================================================
-- QNS Auth Schema - 用户认证与权限管理
-- ============================================================
-- 执行说明：在 Supabase SQL Editor 中运行
-- ============================================================

-- 1. 创建用户表
CREATE TABLE IF NOT EXISTS qns_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,  -- PBKDF2: salt_base64:hash_base64
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('company_admin', 'tech_dept', 'division_user', 'project_user')),
  division_id UUID REFERENCES qns_org_nodes(id) ON DELETE SET NULL,
  project_id UUID REFERENCES qns_org_nodes(id) ON DELETE SET NULL,
  staff_id UUID,  -- 可关联到 staff 表
  is_active BOOLEAN DEFAULT true,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_qns_users_username ON qns_users(username);
CREATE INDEX IF NOT EXISTS idx_qns_users_role ON qns_users(role);
CREATE INDEX IF NOT EXISTS idx_qns_users_active ON qns_users(is_active);

-- RLS（使用 service role key 不需要，关闭避免问题）
ALTER TABLE qns_users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role full access on qns_users" ON qns_users
  FOR ALL USING (true) WITH CHECK (true);

-- Updated_at 触发器
CREATE OR REPLACE FUNCTION qns_update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS qns_users_updated_at ON qns_users;
CREATE TRIGGER qns_users_updated_at
  BEFORE UPDATE ON qns_users
  FOR EACH ROW EXECUTE FUNCTION qns_update_updated_at();

-- 2. 插入默认用户（密码均为 123456，请登录后立即修改）
-- 注意：密码哈希由 PBKDF2 生成，以下为预计算的哈希值
-- PBKDF2(salt="qns_salt_2026", password="123456", iterations=100000, keyLen=32, SHA-256)

INSERT INTO qns_users (username, password_hash, display_name, role, is_active) VALUES
  ('admin', 'cW5zX3NhbHRfMjAyNg==:FcWE+nt3A+Ec03WIMB0sYerKMfLulmgaYX6lbQrZCOI=', '系统管理员', 'company_admin', true)
ON CONFLICT (username) DO NOTHING;

INSERT INTO qns_users (username, password_hash, display_name, role, is_active) VALUES
  ('tech', 'cW5zX3NhbHRfMjAyNg==:FcWE+nt3A+Ec03WIMB0sYerKMfLulmgaYX6lbQrZCOI=', '科技部管理员', 'tech_dept', true)
ON CONFLICT (username) DO NOTHING;

INSERT INTO qns_users (username, password_hash, display_name, role, is_active) VALUES
  ('division', 'cW5zX3NhbHRfMjAyNg==:FcWE+nt3A+Ec03WIMB0sYerKMfLulmgaYX6lbQrZCOI=', '事业部用户', 'division_user', true)
ON CONFLICT (username) DO NOTHING;

INSERT INTO qns_users (username, password_hash, display_name, role, is_active) VALUES
  ('project', 'cW5zX3NhbHRfMjAyNg==:FcWE+nt3A+Ec03WIMB0sYerKMfLulmgaYX6lbQrZCOI=', '项目部用户', 'project_user', true)
ON CONFLICT (username) DO NOTHING;

COMMENT ON TABLE qns_users IS '质量整改通知系统用户认证表';
COMMENT ON COLUMN qns_users.role IS '角色: company_admin=公司管理层, tech_dept=科技与设计管理部, division_user=事业部, project_user=项目部';
