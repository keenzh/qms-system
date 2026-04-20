'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Building2,
  Plus,
  Trash2,
  Download,
  Upload,
  XCircle,
  Mail,
  Database,
  FolderTree,
  Check,
  Eye,
  EyeOff,
  RefreshCw,
  Save,
  Users,
  Pencil,
  Search,
  UserPlus,
  Shield,
  KeyRound,
  UserCog,
  Lock,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import {
  getOrganizationTree,
  exportData,
  importData,
  getSetting,
  setSetting,
  deleteOrganizationRecursive,
  getAllOrganizations,
  addOrganization,
  updateOrganization,
  clearNotices,
  clearEmailLogs,
  getSubProjectCategories,
} from '@/lib/db-adapter';
import { staff as staffApi, seed as seedApi } from '@/lib/api';
import type { ApiStaff } from '@/lib/api';
import type { Organization, SubProjectCategory } from '@/lib/db-adapter';

export function SettingsPage() {
  const { hasPermission } = useAuth();
  const isAdmin = hasPermission('admin_operations');
  const canManageOrg = hasPermission('manage_organization');
  const canConfigurePush = hasPermission('configure_push');

  return (
    <div className="space-y-6">
      {/* Account management - admin only */}
      {isAdmin && <AccountManagementSection />}

      {/* Organization - company_admin + tech_dept */}
      {canManageOrg && <OrganizationSection />}

      {/* Personnel - always visible for settings access */}
      <PersonnelSection />

      {/* Email/push settings - tech_dept and company_admin */}
      {canConfigurePush && <EmailSettingsSection />}

      {/* Data management (import/export) - admin only */}
      {isAdmin && <DataManagementSection />}

      {/* Category - always visible */}
      <CategorySection />
    </div>
  );
}

// ==================== Account Management (Admin Only) ====================
interface SysUser {
  id: string;
  username: string;
  display_name: string;
  role: string;
  role_display: string;
  role_description?: string;
  division_id: string | null;
  project_id: string | null;
  is_active: boolean;
  last_login: string | null;
  created_at: string;
}

function AccountManagementSection() {
  const { user: currentUser, token } = useAuth();
  const [users, setUsers] = useState<SysUser[]>([]);
  const [allOrgs, setAllOrgs] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');

  // Add/Edit dialog
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<SysUser | null>(null);
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formDisplayName, setFormDisplayName] = useState('');
  const [formRole, setFormRole] = useState('project_user');
  const [formDivisionId, setFormDivisionId] = useState('');
  const [formProjectId, setFormProjectId] = useState('');

  // Batch add dialog
  const [batchDialogOpen, setBatchDialogOpen] = useState(false);
  const [batchRole, setBatchRole] = useState('project_user');
  const [batchDivisionId, setBatchDivisionId] = useState('');
  const [batchProjectId, setBatchProjectId] = useState('');
  const [batchText, setBatchText] = useState('');
  const [batchResults, setBatchResults] = useState<Array<{ success: boolean; username: string; message: string }> | null>(null);

  // Reset password dialog
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetUser, setResetUser] = useState<SysUser | null>(null);
  const [newPassword, setNewPassword] = useState('');

  // Sync from staff
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncResults, setSyncResults] = useState<Array<{ name: string; action: string; username: string; message: string }> | null>(null);
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);

  // Change own password
  const [changePwDialogOpen, setChangePwDialogOpen] = useState(false);
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');

  const showFeedback = (success: boolean, message: string) => {
    setFeedback({ success, message });
    setTimeout(() => setFeedback(null), 4000);
  };

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';
      const resp = await fetch(`${baseUrl}/api/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list_users', token }),
      });
      const data = await resp.json() as { data?: SysUser[] };
      if (data.data) setUsers(data.data);

      const orgs = await getAllOrganizations();
      setAllOrgs(orgs);
    } catch (err) {
      console.error('Failed to load users:', err);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { loadUsers(); }, [loadUsers]);

  // 从人员管理表同步账号到登录账号表
  const handleSyncAccounts = async () => {
    setSyncLoading(true);
    try {
      const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';
      const resp = await fetch(`${baseUrl}/api/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync_users_from_staff', token }),
      });
      const data = await resp.json() as { success?: boolean; error?: string; message?: string; data?: { created: number; updated: number; skipped: number } };
      if (data.error) {
        showFeedback(false, data.error);
      } else if (data.success) {
        const d = data.data;
        showFeedback(true, data.message || `同步完成：新建 ${d?.created || 0} 个，更新 ${d?.updated || 0} 个，跳过 ${d?.skipped || 0} 个`);
        // 同步后重新加载账号列表
        loadUsers();
      } else {
        showFeedback(false, '同步失败，未知响应');
      }
    } catch (err) {
      showFeedback(false, '同步失败，请稍后重试');
    } finally {
      setSyncLoading(false);
    }
  };

  const divisions = allOrgs.filter(o => o.level === 'division');
  const projects = allOrgs.filter(o => o.level === 'project');

  const roleColors: Record<string, string> = {
    company_admin: 'bg-blue-100 text-blue-800',
    tech_dept: 'bg-green-100 text-green-800',
    division_user: 'bg-orange-100 text-orange-800',
    project_user: 'bg-purple-100 text-purple-800',
  };

  const filteredUsers = users.filter(u => {
    const matchSearch = !searchTerm ||
      u.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.display_name.toLowerCase().includes(searchTerm.toLowerCase());
    const matchRole = roleFilter === 'all' || u.role === roleFilter;
    return matchSearch && matchRole;
  });

  const callAuthApi = async (body: Record<string, unknown>) => {
    const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';
    const resp = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, ...body }),
    });
    return resp.json();
  };

  const openAddDialog = () => {
    setEditingUser(null);
    setFormUsername('');
    setFormPassword('');
    setFormDisplayName('');
    setFormRole('project_user');
    setFormDivisionId('');
    setFormProjectId('');
    setDialogOpen(true);
  };

  const openEditDialog = (u: SysUser) => {
    setEditingUser(u);
    setFormUsername(u.username);
    setFormPassword('');
    setFormDisplayName(u.display_name);
    setFormRole(u.role);
    setFormDivisionId(u.division_id || '');
    setFormProjectId(u.project_id || '');
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!formDisplayName.trim()) return;
    setActionLoading(true);
    try {
      if (editingUser) {
        const result = await callAuthApi({
          action: 'update_user',
          id: editingUser.id,
          display_name: formDisplayName.trim(),
          role: formRole,
          division_id: formDivisionId || null,
          project_id: formProjectId || null,
        });
        if (result.error) throw new Error(result.error);
        showFeedback(true, '用户信息已更新');
      } else {
        if (!formUsername.trim() || !formPassword.trim()) {
          showFeedback(false, '用户名和密码为必填项');
          setActionLoading(false);
          return;
        }
        const result = await callAuthApi({
          action: 'create_user',
          username: formUsername.trim(),
          password: formPassword,
          display_name: formDisplayName.trim(),
          role: formRole,
          division_id: formDivisionId || null,
          project_id: formProjectId || null,
        });
        if (result.error) throw new Error(result.error);
        showFeedback(true, '用户创建成功');
      }
      setDialogOpen(false);
      loadUsers();
    } catch (err) {
      showFeedback(false, err instanceof Error ? err.message : '操作失败');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async (u: SysUser) => {
    if (!window.confirm(`确定要删除用户"${u.display_name}"(${u.username})吗？此操作不可撤销。`)) return;
    setActionLoading(true);
    try {
      const result = await callAuthApi({ action: 'delete_user', id: u.id });
      if (result.error) throw new Error(result.error);
      showFeedback(true, '用户已删除');
      loadUsers();
    } catch (err) {
      showFeedback(false, err instanceof Error ? err.message : '删除失败');
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleActive = async (u: SysUser) => {
    setActionLoading(true);
    try {
      const result = await callAuthApi({
        action: 'update_user',
        id: u.id,
        is_active: !u.is_active,
      });
      if (result.error) throw new Error(result.error);
      showFeedback(true, u.is_active ? '账号已禁用' : '账号已启用');
      loadUsers();
    } catch (err) {
      showFeedback(false, err instanceof Error ? err.message : '操作失败');
    } finally {
      setActionLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!resetUser || !newPassword.trim()) return;
    if (newPassword.length < 6) {
      showFeedback(false, '密码长度不能少于6位');
      return;
    }
    setActionLoading(true);
    try {
      const result = await callAuthApi({
        action: 'reset_password',
        id: resetUser.id,
        new_password: newPassword.trim(),
      });
      if (result.error) throw new Error(result.error);
      showFeedback(true, `已重置 ${resetUser.display_name} 的密码`);
      setResetDialogOpen(false);
      setResetUser(null);
      setNewPassword('');
    } catch (err) {
      showFeedback(false, err instanceof Error ? err.message : '密码重置失败');
    } finally {
      setActionLoading(false);
    }
  };

  const handleBatchAdd = async () => {
    if (!batchText.trim()) {
      showFeedback(false, '请输入账号信息');
      return;
    }
    setActionLoading(true);
    setBatchResults(null);
    try {
      const lines = batchText.trim().split('\n').filter(l => l.trim());
      const batchUsers = lines.map(line => {
        const parts = line.split(/[,，\t]+/).map(s => s.trim());
        return {
          username: parts[0] || '',
          password: parts[1] || '123456',
          display_name: parts[2] || parts[0] || '',
          role: batchRole,
          division_id: batchDivisionId || undefined,
          project_id: batchProjectId || undefined,
        };
      });

      const result = await callAuthApi({
        action: 'batch_create_users',
        users: batchUsers,
      });

      if (result.error) throw new Error(result.error);
      setBatchResults(result.data || []);
      showFeedback(true, result.message || '批量创建完成');
      loadUsers();
    } catch (err) {
      showFeedback(false, err instanceof Error ? err.message : '批量创建失败');
    } finally {
      setActionLoading(false);
    }
  };

  const formatDate = (date: string | null) => {
    if (!date) return '—';
    try { return new Date(date).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); }
    catch { return '—'; }
  };

  const getDivisionName = (divId: string | null) => allOrgs.find(o => o.id === divId)?.name || '—';
  const getProjectName = (projId: string | null) => allOrgs.find(o => o.id === projId)?.name || '—';

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Shield className="h-5 w-5 text-green-700" />
              账号管理
              <Badge variant="outline" className="text-xs text-green-700 border-green-200">仅管理员</Badge>
            </CardTitle>
            <CardDescription>管理系统登录账号，支持三级组织权限体系配置</CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleSyncAccounts} disabled={syncLoading}>
              <RefreshCw className={`h-4 w-4 mr-1.5 ${syncLoading ? 'animate-spin' : ''}`} />
              {syncLoading ? '同步中...' : '从人员同步账号'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => { setBatchDialogOpen(true); setBatchResults(null); setBatchText(''); }}>
              <UserPlus className="h-4 w-4 mr-1.5" />
              批量添加
            </Button>
            <Button size="sm" onClick={openAddDialog} className="bg-green-700 hover:bg-green-800">
              <Plus className="h-4 w-4 mr-1.5" />
              添加账号
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {feedback && (
          <div className={`flex items-center gap-2 p-3 rounded-md text-sm mb-4 ${
            feedback.success ? 'bg-green-50 text-green-800 border border-green-200' : 'bg-red-50 text-red-800 border border-red-200'
          }`}>
            {feedback.success ? <Check className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Role Legend */}
        <div className="flex flex-wrap gap-2 mb-4 p-3 bg-muted/30 rounded-lg text-xs">
          <span className="text-muted-foreground">权限说明：</span>
          {[
            { role: 'company_admin', label: '公司直属', desc: '全权限+组织配置+查看全部' },
            { role: 'tech_dept', label: '系统管理员', desc: '全部权限+推送配置+导入导出+账号管理' },
            { role: 'division_user', label: '事业部工程部', desc: '本事业部数据+开具整改单+验证整改' },
            { role: 'project_user', label: '项目部', desc: '本项目通知单+接收回复+提交整改' },
          ].map(r => (
            <Badge key={r.role} variant="outline" className={`${roleColors[r.role]} text-xs`}>
              {r.label}：{r.desc}
            </Badge>
          ))}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap gap-3 mb-4">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="搜索用户名、姓名..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="pl-9" />
          </div>
          <Select value={roleFilter} onValueChange={setRoleFilter}>
            <SelectTrigger className="w-[160px]">
              <SelectValue placeholder="角色筛选" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部角色</SelectItem>
              <SelectItem value="company_admin">公司管理层</SelectItem>
              <SelectItem value="tech_dept">系统管理员</SelectItem>
              <SelectItem value="division_user">事业部</SelectItem>
              <SelectItem value="project_user">项目部</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> 加载中...
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground text-sm">
            {users.length === 0 ? '暂无系统账号' : '没有匹配的搜索结果'}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead className="w-[100px]">用户名</TableHead>
                  <TableHead className="w-[100px]">姓名</TableHead>
                  <TableHead className="w-[120px]">角色</TableHead>
                  <TableHead className="w-[100px]">所属事业部</TableHead>
                  <TableHead className="w-[100px]">所属项目</TableHead>
                  <TableHead className="w-[80px]">状态</TableHead>
                  <TableHead className="w-[120px]">最后登录</TableHead>
                  <TableHead className="w-[180px] text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsers.map(u => (
                  <TableRow key={u.id} className={!u.is_active ? 'opacity-50' : ''}>
                    <TableCell className="font-mono text-sm">{u.username}</TableCell>
                    <TableCell className="font-medium">{u.display_name}</TableCell>
                    <TableCell>
                      <Badge className={`text-xs ${roleColors[u.role] || ''}`}>
                        {u.role_display || u.role}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">{getDivisionName(u.division_id)}</TableCell>
                    <TableCell className="text-sm">{getProjectName(u.project_id)}</TableCell>
                    <TableCell>
                      <Badge variant={u.is_active ? 'outline' : 'destructive'} className="text-xs">
                        {u.is_active ? '正常' : '已禁用'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDate(u.last_login)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" className="h-7" onClick={() => openEditDialog(u)} title="编辑">
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7" onClick={() => { setResetUser(u); setNewPassword(''); setResetDialogOpen(true); }} title="重置密码">
                          <KeyRound className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7"
                          onClick={() => handleToggleActive(u)}
                          title={u.is_active ? '禁用' : '启用'}
                        >
                          {u.is_active ? <Lock className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        </Button>
                        {u.id !== currentUser?.id && (
                          <Button variant="ghost" size="sm" className="h-7 text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => handleDelete(u)} title="删除">
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        <div className="mt-2 text-xs text-muted-foreground">
          共 {users.length} 个账号{filteredUsers.length !== users.length ? `，当前显示 ${filteredUsers.length} 个` : ''}
        </div>

        {/* Add/Edit Dialog */}
        {dialogOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setDialogOpen(false)}>
            <div className="bg-white rounded-lg p-6 max-w-lg w-full mx-4 shadow-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <h3 className="text-lg font-semibold mb-4">
                {editingUser ? '编辑账号' : '添加账号'}
              </h3>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="mb-1.5">用户名 <span className="text-red-500">*</span></Label>
                    <Input value={formUsername} onChange={(e) => setFormUsername(e.target.value)} placeholder="登录用户名" disabled={!!editingUser} />
                  </div>
                  <div>
                    <Label className="mb-1.5">{editingUser ? '新密码（留空不修改）' : '初始密码'} {!editingUser && <span className="text-red-500">*</span>}</Label>
                    <Input type="password" value={formPassword} onChange={(e) => setFormPassword(e.target.value)} placeholder={editingUser ? '留空不修改' : '初始密码'} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="mb-1.5">姓名 <span className="text-red-500">*</span></Label>
                    <Input value={formDisplayName} onChange={(e) => setFormDisplayName(e.target.value)} placeholder="真实姓名" />
                  </div>
                  <div>
                    <Label className="mb-1.5">系统角色 <span className="text-red-500">*</span></Label>
                    <Select value={formRole} onValueChange={(v) => { setFormRole(v); setFormProjectId(''); }}>
                      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="company_admin">公司管理层</SelectItem>
                        <SelectItem value="tech_dept">系统管理员</SelectItem>
                        <SelectItem value="division_user">事业部</SelectItem>
                        <SelectItem value="project_user">项目部</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {(formRole === 'division_user' || formRole === 'project_user') && (
                  <div>
                    <Label className="mb-1.5">所属事业部</Label>
                    <Select value={formDivisionId} onValueChange={(v) => { setFormDivisionId(v === 'none' ? '' : v); setFormProjectId(''); }}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="选择事业部" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">无</SelectItem>
                        {divisions.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {formRole === 'project_user' && (
                  <div>
                    <Label className="mb-1.5">所属项目 <span className="text-red-500">*</span></Label>
                    <Select value={formProjectId} onValueChange={(v) => setFormProjectId(v === 'none' ? '' : v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="选择项目" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">无</SelectItem>
                        {projects.filter(p => !formDivisionId || p.parentId === formDivisionId).map(p => (
                          <SelectItem key={p.id} value={p.id}>{p.name}{p.code ? ` (${p.code})` : ''}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="outline" onClick={() => setDialogOpen(false)}>取消</Button>
                  <Button onClick={handleSave} disabled={actionLoading || !formDisplayName.trim()} className="bg-green-700 hover:bg-green-800">
                    {actionLoading ? '保存中...' : '保存'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Batch Add Dialog */}
        {batchDialogOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setBatchDialogOpen(false)}>
            <div className="bg-white rounded-lg p-6 max-w-2xl w-full mx-4 shadow-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <h3 className="text-lg font-semibold mb-1">批量添加账号</h3>
              <p className="text-sm text-muted-foreground mb-4">每行一个账号，格式：用户名,密码,姓名（密码可省略，默认123456）</p>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="mb-1.5">系统角色 <span className="text-red-500">*</span></Label>
                    <Select value={batchRole} onValueChange={(v) => { setBatchRole(v); setBatchProjectId(''); }}>
                      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="company_admin">公司管理层</SelectItem>
                        <SelectItem value="tech_dept">系统管理员</SelectItem>
                        <SelectItem value="division_user">事业部</SelectItem>
                        <SelectItem value="project_user">项目部</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="mb-1.5">默认事业部</Label>
                    <Select value={batchDivisionId} onValueChange={(v) => { setBatchDivisionId(v === 'none' ? '' : v); setBatchProjectId(''); }}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="选择事业部（可选）" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">不指定</SelectItem>
                        {divisions.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {batchRole === 'project_user' && (
                  <div>
                    <Label className="mb-1.5">默认项目</Label>
                    <Select value={batchProjectId} onValueChange={(v) => setBatchProjectId(v === 'none' ? '' : v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="选择项目（可选）" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">不指定</SelectItem>
                        {projects.filter(p => !batchDivisionId || p.parentId === batchDivisionId).map(p => (
                          <SelectItem key={p.id} value={p.id}>{p.name}{p.code ? ` (${p.code})` : ''}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div>
                  <Label className="mb-1.5">账号列表 <span className="text-red-500">*</span></Label>
                  <textarea
                    className="w-full min-h-[200px] rounded-md border px-3 py-2 text-sm font-mono"
                    placeholder={`示例：\nzhangsan,123456,张三\nlisi,,李四（密码默认123456）\nwangwu,Ww@2026,王五`}
                    value={batchText}
                    onChange={(e) => setBatchText(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground mt-1">用逗号或Tab分隔，格式：用户名,密码,姓名</p>
                </div>
                {batchResults && (
                  <div className="rounded-lg border p-3 max-h-[200px] overflow-y-auto">
                    <p className="text-sm font-medium mb-2">创建结果：</p>
                    {batchResults.map((r, i) => (
                      <div key={i} className={`text-xs flex items-center gap-1.5 py-0.5 ${r.success ? 'text-green-700' : 'text-red-600'}`}>
                        {r.success ? <Check className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                        <span>{r.username}: {r.success ? '成功' : r.message}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="outline" onClick={() => setBatchDialogOpen(false)}>取消</Button>
                  <Button onClick={handleBatchAdd} disabled={actionLoading || !batchText.trim()} className="bg-green-700 hover:bg-green-800">
                    {actionLoading ? '创建中...' : `批量创建（${batchText.trim().split('\n').filter(l => l.trim()).length} 个）`}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Reset Password Dialog */}
        {resetDialogOpen && resetUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setResetDialogOpen(false)}>
            <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 shadow-lg" onClick={e => e.stopPropagation()}>
              <h3 className="text-lg font-semibold mb-1">重置密码</h3>
              <p className="text-sm text-muted-foreground mb-4">为用户 <span className="font-medium">{resetUser.display_name}</span>（{resetUser.username}）设置新密码</p>
              <div className="space-y-4">
                <div>
                  <Label className="mb-1.5">新密码 <span className="text-red-500">*</span></Label>
                  <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="请输入新密码（至少6位）" />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setResetDialogOpen(false)}>取消</Button>
                  <Button onClick={handleResetPassword} disabled={actionLoading || newPassword.length < 6} className="bg-green-700 hover:bg-green-800">
                    {actionLoading ? '重置中...' : '确认重置'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ==================== Organization Management ====================
function OrganizationSection() {
  const [orgTree, setOrgTree] = useState<ReturnType<typeof getOrganizationTree> extends Promise<infer T> ? T : never>([]);
  const [allOrgs, setAllOrgs] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [initOrgLoading, setInitOrgLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null);

  // Add dialog state
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgCode, setNewOrgCode] = useState('');
  const [newOrgLevel, setNewOrgLevel] = useState<'company' | 'division' | 'project'>('division');
  const [newOrgParentId, setNewOrgParentId] = useState('');

  // Edit dialog state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editOrg, setEditOrg] = useState<Organization | null>(null);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editManager, setEditManager] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editLocation, setEditLocation] = useState('');

  const showFeedback = (success: boolean, message: string) => {
    setFeedback({ success, message });
    setTimeout(() => setFeedback(null), 3000);
  };

  const loadOrgs = useCallback(async () => {
    setLoading(true);
    try {
      const tree = await getOrganizationTree();
      setOrgTree(tree as never);
      const all = await getAllOrganizations();
      setAllOrgs(all);
    } catch (err) {
      console.error('Failed to load organizations:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrgs();
  }, [loadOrgs]);

  const handleAdd = async () => {
    if (!newOrgName.trim()) return;
    setActionLoading(true);
    try {
      let parentId: string | undefined;

      if (newOrgLevel === 'division') {
        // Division can be under a company, find the first company
        const company = allOrgs.find(o => o.level === 'company');
        parentId = company?.id || undefined;
      } else if (newOrgLevel === 'project') {
        // Project must be under a division
        parentId = newOrgParentId || undefined;
      }
      // company has no parent

      await addOrganization({
        id: crypto.randomUUID(),
        name: newOrgName.trim(),
        code: newOrgCode.trim() || undefined,
        level: newOrgLevel,
        parentId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      setAddDialogOpen(false);
      setNewOrgName('');
      setNewOrgCode('');
      setNewOrgParentId('');
      showFeedback(true, '添加成功');
      loadOrgs();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '添加失败';
      console.error('[Settings] handleAdd failed:', message);
      showFeedback(false, `添加失败: ${message}`);
    } finally {
      setActionLoading(false);
    }
  };

  const openEditDialog = (org: Organization) => {
    setEditOrg(org);
    setEditName(org.name);
    setEditCode(org.code || '');
    // Read extra fields from the raw API data (stored in organization tree items)
    const rawOrg = org as unknown as Record<string, unknown>;
    setEditDescription((rawOrg.description as string) || '');
    setEditManager((rawOrg.manager as string) || (org.contactPerson as string) || '');
    setEditPhone((rawOrg.phone as string) || (org.contactPhone as string) || '');
    setEditLocation((rawOrg.location as string) || '');
    setEditDialogOpen(true);
  };

  const handleEdit = async () => {
    if (!editOrg || !editName.trim()) return;
    setActionLoading(true);
    try {
      const data: Record<string, unknown> = { name: editName.trim() };
      if (editCode.trim()) data.code = editCode.trim();
      if (editDescription.trim()) data.description = editDescription.trim();
      if (editManager.trim()) data.manager = editManager.trim();
      if (editPhone.trim()) data.phone = editPhone.trim();
      if (editLocation.trim()) data.location = editLocation.trim();

      await updateOrganization(editOrg.id, data as Parameters<typeof updateOrganization>[1]);
      setEditDialogOpen(false);
      showFeedback(true, '更新成功');
      loadOrgs();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '未知错误';
      console.error('[Settings] handleEdit failed:', message);
      showFeedback(false, `更新失败: ${message}`);
    } finally {
      setActionLoading(false);
    }
  };

  const confirmDelete = async (org: Organization) => {
    const childCount = org.level === 'company'
      ? allOrgs.filter(o => o.parentId === org.id).length
      : org.level === 'division'
        ? allOrgs.filter(o => o.parentId === org.id).length
        : 0;

    const warning = childCount > 0
      ? `"${org.name}"及其下级 ${childCount} 个子节点将一并删除。`
      : `确定要删除"${org.name}"吗？`;

    if (!window.confirm(warning)) return;

    setActionLoading(true);
    try {
      await deleteOrganizationRecursive(org.id);
      showFeedback(true, '删除成功');
      loadOrgs();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '删除失败';
      console.error('[Settings] confirmDelete failed:', message);
      showFeedback(false, `删除失败: ${message}`);
    } finally {
      setActionLoading(false);
    }
  };

  const divisions = allOrgs.filter(o => o.level === 'division');

  const handleInitOrg = async () => {
    if (!window.confirm(
      '将初始化默认组织架构（含6个事业部、36个项目、145名人员）。\n\n' +
      '系统将自动执行数据库迁移并导入真实组织架构数据。\n' +
      '已有人员不会被覆盖（按工号去重）。\n' +
      '如需重新初始化，请先手动清除组织架构。'
    )) return;
    setInitOrgLoading(true);
    try {
      // Step 1: Run database migration (add new columns, clean old seed data)
      try {
        const migrateRes = await fetch('/api/migrate', { method: 'POST' });
        if (migrateRes.ok) {
          const migrateData = await migrateRes.json();
          console.log('Migration result:', migrateData);
        } else {
          console.warn('Migration endpoint returned:', migrateRes.status, await migrateRes.text());
        }
      } catch (migrateErr) {
        console.warn('Migration step skipped (columns may already exist):', migrateErr);
      }

      // Step 2: Fetch seed data from public directory
      const dataRes = await fetch('/seed-org-data.json');
      if (!dataRes.ok) throw new Error('无法加载种子数据');
      const orgData = await dataRes.json();

      // Step 3: Seed org structure and personnel
      const result = await seedApi.run({ org_data: orgData });
      const r = result.results as Record<string, any>;
      const msg = r.orgNodes
        ? `组织架构: ${r.orgNodes.company}公司 + ${r.orgNodes.divisions}事业部 + ${r.orgNodes.projects}项目`
        : '';
      const staffMsg = r.staff
        ? `人员: ${r.staff.seeded}人已导入${r.staff.skipped > 0 ? ` (${r.staff.skipped}人已存在)` : ''}${r.staff.errors > 0 ? `，${r.staff.errors}条错误` : ''}`
        : '';
      let feedbackMsg = `初始化成功！${msg}。${staffMsg}`;
      if (r.migrationNeeded) {
        feedbackMsg += '\n\n⚠️ 数据库缺少新字段(post_type/emp_type/building_area)，请稍后在Supabase SQL编辑器执行迁移SQL以启用完整功能。';
      }
      showFeedback(true, feedbackMsg);
      loadOrgs();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : '未知错误';
      showFeedback(false, `初始化失败：${errMsg}`);
      console.error('Init org failed:', err);
    } finally {
      setInitOrgLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Building2 className="h-5 w-5 text-blue-900" />
              组织架构管理
            </CardTitle>
            <CardDescription>管理公司、事业部、项目三级组织架构</CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleInitOrg} disabled={initOrgLoading || actionLoading}>
              <Database className={`h-4 w-4 mr-1.5 ${initOrgLoading ? 'animate-spin' : ''}`} />
              初始化默认架构
            </Button>
            <Button size="sm" onClick={() => setAddDialogOpen(true)} className="bg-blue-900 hover:bg-blue-800">
              <Plus className="h-4 w-4 mr-1.5" />
              添加
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {/* Feedback */}
        {feedback && (
          <div className={`flex items-center gap-2 p-3 rounded-md text-sm mb-4 ${
            feedback.success
              ? 'bg-green-50 text-green-800 border border-green-200'
              : 'bg-red-50 text-red-800 border border-red-200'
          }`}>
            {feedback.success ? <Check className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
            <span>{feedback.message}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
            加载中...
          </div>
        ) : (
          <div className="space-y-3">
            {orgTree.map((company) => (
              <div key={company.id} className="space-y-2">
                {/* Company */}
                <div className="flex items-center gap-2 p-3 rounded-lg bg-blue-50 border border-blue-100">
                  <Building2 className="h-5 w-5 text-blue-900 flex-shrink-0" />
                  <span className="font-semibold text-blue-900">{company.name}</span>
                  <Badge variant="outline" className="text-xs">公司</Badge>
                  <div className="flex-1" />
                  <Button variant="ghost" size="sm" className="h-7" onClick={() => openEditDialog(company as unknown as Organization)}>
                    <Pencil className="h-3 w-3" />
                  </Button>
                </div>

                {/* Divisions */}
                {(company as never)['divisions']?.length > 0 && (
                  <div className="ml-6 space-y-2">
                    {((company as never)['divisions'] as Organization[]).map((div) => (
                      <div key={div.id}>
                        <div className="flex items-center gap-2 p-2 rounded-lg hover:bg-muted/50">
                          <FolderTree className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                          <span className="text-sm font-medium">{div.name}</span>
                          <Badge variant="secondary" className="text-xs">事业部</Badge>
                          <div className="flex-1" />
                          <Button variant="ghost" size="sm" className="h-7" onClick={() => openEditDialog(div)}>
                            <Pencil className="h-3 w-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-red-500 hover:text-red-700 hover:bg-red-50"
                            onClick={() => confirmDelete(div)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>

                        {/* Projects under division */}
                        {allOrgs
                          .filter(o => o.parentId === div.id)
                          .map(proj => (
                            <div key={proj.id} className="ml-8 flex items-center gap-2 p-2 rounded-lg hover:bg-muted/30">
                              <div className="w-2 h-2 rounded-full bg-muted-foreground/40 flex-shrink-0" />
                              <span className="text-sm">{proj.name}{proj.code ? ` (${proj.code})` : ''}</span>
                              <Badge variant="outline" className="text-xs">项目</Badge>
                              <div className="flex-1" />
                              <Button variant="ghost" size="sm" className="h-7" onClick={() => openEditDialog(proj)}>
                                <Pencil className="h-3 w-3" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 text-red-500 hover:text-red-700 hover:bg-red-50"
                                onClick={() => confirmDelete(proj)}
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {orgTree.length === 0 && (
              <div className="text-center py-8 text-muted-foreground text-sm">
                暂无组织架构数据
              </div>
            )}
          </div>
        )}

        {/* Add Dialog */}
        {addDialogOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setAddDialogOpen(false)}>
            <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 shadow-lg" onClick={e => e.stopPropagation()}>
              <h3 className="text-lg font-semibold mb-4">添加组织节点</h3>
              <div className="space-y-4">
                <div>
                  <Label className="mb-1.5">层级类型</Label>
                  <Select value={newOrgLevel} onValueChange={(v) => setNewOrgLevel(v as 'company' | 'division' | 'project')}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="company">公司</SelectItem>
                      <SelectItem value="division">事业部</SelectItem>
                      <SelectItem value="project">项目</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {newOrgLevel === 'project' && (
                  <div>
                    <Label className="mb-1.5">所属事业部</Label>
                    <Select value={newOrgParentId} onValueChange={setNewOrgParentId}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="请选择事业部" />
                      </SelectTrigger>
                      <SelectContent>
                        {divisions.map(div => (
                          <SelectItem key={div.id} value={div.id}>{div.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div>
                  <Label className="mb-1.5">名称 <span className="text-red-500">*</span></Label>
                  <Input
                    placeholder="请输入名称"
                    value={newOrgName}
                    onChange={(e) => setNewOrgName(e.target.value)}
                  />
                </div>

                <div>
                  <Label className="mb-1.5">编码 <span className="text-muted-foreground font-normal">（可选）</span></Label>
                  <Input
                    placeholder="如：DIV001、PRJ001"
                    value={newOrgCode}
                    onChange={(e) => setNewOrgCode(e.target.value)}
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setAddDialogOpen(false)}>取消</Button>
                  <Button
                    onClick={handleAdd}
                    disabled={actionLoading || !newOrgName.trim() || (newOrgLevel === 'project' && !newOrgParentId)}
                    className="bg-blue-900 hover:bg-blue-800"
                  >
                    {actionLoading ? '添加中...' : '添加'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Edit Dialog */}
        {editDialogOpen && editOrg && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setEditDialogOpen(false)}>
            <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 shadow-lg" onClick={e => e.stopPropagation()}>
              <h3 className="text-lg font-semibold mb-1">
                编辑{editOrg.level === 'company' ? '公司' : editOrg.level === 'division' ? '事业部' : '项目'}信息
              </h3>
              <p className="text-sm text-muted-foreground mb-4">{editOrg.name}</p>
              <div className="space-y-4">
                <div>
                  <Label className="mb-1.5">名称 <span className="text-red-500">*</span></Label>
                  <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
                </div>
                <div>
                  <Label className="mb-1.5">编码</Label>
                  <Input value={editCode} onChange={(e) => setEditCode(e.target.value)} placeholder="组织编码" />
                </div>
                <div>
                  <Label className="mb-1.5">描述</Label>
                  <Input value={editDescription} onChange={(e) => setEditDescription(e.target.value)} placeholder="简要描述" />
                </div>
                {editOrg.level !== 'company' && (
                  <>
                    <div>
                      <Label className="mb-1.5">{editOrg.level === 'project' ? '项目经理' : '负责人'}</Label>
                      <Input value={editManager} onChange={(e) => setEditManager(e.target.value)} placeholder="负责人" />
                    </div>
                    <div>
                      <Label className="mb-1.5">联系电话</Label>
                      <Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="联系电话" />
                    </div>
                  </>
                )}
                {editOrg.level === 'project' && (
                  <div>
                    <Label className="mb-1.5">项目地址</Label>
                    <Input value={editLocation} onChange={(e) => setEditLocation(e.target.value)} placeholder="项目所在地" />
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setEditDialogOpen(false)}>取消</Button>
                  <Button
                    onClick={handleEdit}
                    disabled={actionLoading || !editName.trim()}
                    className="bg-blue-900 hover:bg-blue-800"
                  >
                    {actionLoading ? '保存中...' : '保存'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ==================== Personnel Management ====================
function PersonnelSection() {
  const [staffList, setStaffList] = useState<ApiStaff[]>([]);
  const [allOrgs, setAllOrgs] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDivision, setFilterDivision] = useState('');
  const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null);

  // Dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<ApiStaff | null>(null);
  const [formName, setFormName] = useState('');
  const [formEmployeeId, setFormEmployeeId] = useState('');
  const [formPosition, setFormPosition] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formDepartment, setFormDepartment] = useState('');
  const [formDivision, setFormDivision] = useState('');
  const [formProject, setFormProject] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formRole, setFormRole] = useState('staff');

  const showFeedback = (success: boolean, message: string) => {
    setFeedback({ success, message });
    setTimeout(() => setFeedback(null), 3000);
  };

  const loadStaff = useCallback(async () => {
    setLoading(true);
    try {
      const [staffResult, orgs] = await Promise.all([
        staffApi.list({}),
        getAllOrganizations(),
      ]);
      setStaffList(staffResult.data);
      setAllOrgs(orgs);
    } catch (err) {
      console.error('Failed to load staff:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  const divisions = allOrgs.filter(o => o.level === 'division');
  const projects = allOrgs.filter(o => o.level === 'project');

  const filteredStaff = staffList.filter(s => {
    const matchSearch = !searchTerm ||
      s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (s.employee_id || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (s.department || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (s.position || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchDivision = !filterDivision || s.division_id === filterDivision;
    return matchSearch && matchDivision;
  });

  const openAddDialog = () => {
    setEditingStaff(null);
    setFormName('');
    setFormEmployeeId('');
    setFormPosition('');
    setFormTitle('');
    setFormDepartment('');
    setFormDivision('');
    setFormProject('');
    setFormPhone('');
    setFormEmail('');
    setFormRole('staff');
    setDialogOpen(true);
  };

  const openEditDialog = (staff: ApiStaff) => {
    setEditingStaff(staff);
    setFormName(staff.name);
    setFormEmployeeId(staff.employee_id || '');
    setFormPosition(staff.position || '');
    setFormTitle(staff.title || '');
    setFormDepartment(staff.department || '');
    setFormDivision(staff.division_id || '');
    setFormProject(staff.project_id || '');
    setFormPhone(staff.phone || '');
    setFormEmail(staff.email || '');
    setFormRole(staff.role || 'staff');
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!formName.trim()) return;
    setActionLoading(true);
    try {
      const data = {
        name: formName.trim(),
        employee_id: formEmployeeId.trim() || undefined,
        position: formPosition.trim() || undefined,
        title: formTitle.trim() || undefined,
        department: formDepartment.trim() || undefined,
        division_id: formDivision || null,
        project_id: formProject || null,
        phone: formPhone.trim() || undefined,
        email: formEmail.trim() || undefined,
        role: formRole,
      };

      if (editingStaff) {
        await staffApi.update(editingStaff.id, data);
        showFeedback(true, '人员信息已更新');
      } else {
        await staffApi.create(data);
        showFeedback(true, '人员已添加');
      }

      setDialogOpen(false);
      loadStaff();
    } catch (err) {
      showFeedback(false, editingStaff ? '更新失败' : '添加失败');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async (staff: ApiStaff) => {
    if (!window.confirm(`确定要删除人员"${staff.name}"吗？此操作不可撤销。`)) return;
    setActionLoading(true);
    try {
      await staffApi.delete(staff.id);
      showFeedback(true, '人员已删除');
      loadStaff();
    } catch (err) {
      showFeedback(false, '删除失败');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSync = async () => {
    setActionLoading(true);
    try {
      const result = await staffApi.sync();
      showFeedback(true, result.message || '同步完成');
      loadStaff();
    } catch (err) {
      showFeedback(false, '同步失败，请稍后重试');
    } finally {
      setActionLoading(false);
    }
  };

  const getDivisionName = (divId: string | null) => {
    if (!divId) return '—';
    return allOrgs.find(o => o.id === divId)?.name || '—';
  };

  const getProjectName = (projId: string | null) => {
    if (!projId) return '—';
    return allOrgs.find(o => o.id === projId)?.name || '—';
  };

  const roleLabel: Record<string, string> = {
    staff: '普通员工',
    manager: '项目经理',
    director: '总监',
    admin: '管理员',
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-5 w-5 text-blue-900" />
              人员管理
            </CardTitle>
            <CardDescription>管理人员信息，支持与QMS系统同步</CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleSync} disabled={actionLoading}>
              <RefreshCw className={`h-4 w-4 mr-1.5 ${actionLoading ? 'animate-spin' : ''}`} />
              QMS同步
            </Button>
            <Button size="sm" onClick={openAddDialog} className="bg-blue-900 hover:bg-blue-800">
              <UserPlus className="h-4 w-4 mr-1.5" />
              添加人员
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {/* Feedback */}
        {feedback && (
          <div className={`flex items-center gap-2 p-3 rounded-md text-sm mb-4 ${
            feedback.success
              ? 'bg-green-50 text-green-800 border border-green-200'
              : 'bg-red-50 text-red-800 border border-red-200'
          }`}>
            {feedback.success ? <Check className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap gap-3 mb-4">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="搜索姓名、工号、部门、职位..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={filterDivision} onValueChange={setFilterDivision}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="筛选事业部" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部事业部</SelectItem>
              {divisions.map(d => (
                <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
            加载中...
          </div>
        ) : filteredStaff.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground text-sm">
            {staffList.length === 0 ? '暂无人员数据，点击"添加人员"开始' : '没有匹配的搜索结果'}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead className="w-[80px]">工号</TableHead>
                  <TableHead className="w-[100px]">姓名</TableHead>
                  <TableHead className="w-[120px]">职位/职称</TableHead>
                  <TableHead className="w-[100px]">部门</TableHead>
                  <TableHead className="w-[120px]">所属事业部</TableHead>
                  <TableHead className="w-[120px]">所属项目</TableHead>
                  <TableHead className="w-[120px]">联系方式</TableHead>
                  <TableHead className="w-[80px]">角色</TableHead>
                  <TableHead className="w-[100px] text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredStaff.map(s => (
                  <TableRow key={s.id} className={!s.is_active ? 'opacity-50' : ''}>
                    <TableCell className="font-mono text-xs">{s.employee_id || '—'}</TableCell>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell>
                      <div className="text-sm">{s.position || '—'}</div>
                      <div className="text-xs text-muted-foreground">{s.title || ''}</div>
                    </TableCell>
                    <TableCell className="text-sm">{s.department || '—'}</TableCell>
                    <TableCell className="text-sm">{getDivisionName(s.division_id)}</TableCell>
                    <TableCell className="text-sm">{getProjectName(s.project_id)}</TableCell>
                    <TableCell>
                      <div className="text-sm">{s.phone || '—'}</div>
                      <div className="text-xs text-muted-foreground">{s.email || ''}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={s.role === 'admin' ? 'destructive' : s.role === 'manager' ? 'default' : 'secondary'} className="text-xs">
                        {roleLabel[s.role || 'staff'] || s.role}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" className="h-7" onClick={() => openEditDialog(s)}>
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-red-500 hover:text-red-700 hover:bg-red-50"
                          onClick={() => handleDelete(s)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {staffList.length > 0 && (
          <div className="mt-2 text-xs text-muted-foreground">
            共 {staffList.length} 人{filteredStaff.length !== staffList.length ? `，当前显示 ${filteredStaff.length} 人` : ''}
          </div>
        )}

        {/* Add/Edit Dialog */}
        {dialogOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setDialogOpen(false)}>
            <div className="bg-white rounded-lg p-6 max-w-lg w-full mx-4 shadow-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <h3 className="text-lg font-semibold mb-4">
                {editingStaff ? '编辑人员信息' : '添加人员'}
              </h3>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="mb-1.5">姓名 <span className="text-red-500">*</span></Label>
                    <Input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="姓名" />
                  </div>
                  <div>
                    <Label className="mb-1.5">工号</Label>
                    <Input value={formEmployeeId} onChange={(e) => setFormEmployeeId(e.target.value)} placeholder="员工工号" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="mb-1.5">职位</Label>
                    <Input value={formPosition} onChange={(e) => setFormPosition(e.target.value)} placeholder="岗位职务" />
                  </div>
                  <div>
                    <Label className="mb-1.5">职称</Label>
                    <Input value={formTitle} onChange={(e) => setFormTitle(e.target.value)} placeholder="专业职称" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="mb-1.5">部门</Label>
                    <Input value={formDepartment} onChange={(e) => setFormDepartment(e.target.value)} placeholder="所属部门" />
                  </div>
                  <div>
                    <Label className="mb-1.5">角色</Label>
                    <Select value={formRole} onValueChange={setFormRole}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="staff">普通员工</SelectItem>
                        <SelectItem value="manager">项目经理</SelectItem>
                        <SelectItem value="director">总监</SelectItem>
                        <SelectItem value="admin">管理员</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="mb-1.5">所属事业部</Label>
                    <Select value={formDivision} onValueChange={(v) => { setFormDivision(v === 'none' ? '' : v); setFormProject(''); }}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="选择事业部" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">无</SelectItem>
                        {divisions.map(d => (
                          <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="mb-1.5">所属项目</Label>
                    <Select value={formProject} onValueChange={(v) => setFormProject(v === 'none' ? '' : v)}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="选择项目" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">无</SelectItem>
                        {projects
                          .filter(p => !formDivision || p.parentId === formDivision)
                          .map(p => (
                            <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="mb-1.5">电话</Label>
                    <Input value={formPhone} onChange={(e) => setFormPhone(e.target.value)} placeholder="联系电话" />
                  </div>
                  <div>
                    <Label className="mb-1.5">邮箱</Label>
                    <Input type="email" value={formEmail} onChange={(e) => setFormEmail(e.target.value)} placeholder="电子邮箱" />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="outline" onClick={() => setDialogOpen(false)}>取消</Button>
                  <Button
                    onClick={handleSave}
                    disabled={actionLoading || !formName.trim()}
                    className="bg-blue-900 hover:bg-blue-800"
                  >
                    {actionLoading ? '保存中...' : '保存'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ==================== Email Settings ====================
function EmailSettingsSection() {
  const [emailMode, setEmailMode] = useState<'api' | 'client'>('api');
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [fromEmail, setFromEmail] = useState('');
  const [defaultRecipients, setDefaultRecipients] = useState('');
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [wecomEnabled, setWecomEnabled] = useState(false);
  const [wecomWebhookUrl, setWecomWebhookUrl] = useState('');
  const [showWecomUrl, setShowWecomUrl] = useState(false);
  const [wecomTestResult, setWecomTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [wecomTesting, setWecomTesting] = useState(false);

  useEffect(() => {
    async function loadSettings() {
      const mode = await getSetting('email_mode');
      setEmailMode(mode === 'client' ? 'client' : 'api');
      const key = await getSetting('resend_api_key');
      setApiKey(key);
      const from = await getSetting('resend_from_email');
      setFromEmail(from);
      const recipients = await getSetting('default_recipients');
      setDefaultRecipients(recipients);
      const wecomEnabledVal = await getSetting('wecom_enabled');
      setWecomEnabled(wecomEnabledVal === 'true');
      const wecomUrl = await getSetting('wecom_webhook_url');
      setWecomWebhookUrl(wecomUrl || '');
    }
    loadSettings();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setTestResult(null);
    try {
      await setSetting('email_mode', emailMode);
      if (emailMode === 'api') {
        await setSetting('resend_api_key', apiKey);
        await setSetting('resend_from_email', fromEmail);
      }
      await setSetting('default_recipients', defaultRecipients);
      await setSetting('wecom_enabled', wecomEnabled ? 'true' : 'false');
      await setSetting('wecom_webhook_url', wecomWebhookUrl);
      setTestResult({ success: true, message: '设置已保存' });
    } catch (err) {
      setTestResult({ success: false, message: '保存失败，请稍后重试' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestEmail = async () => {
    if (!apiKey) {
      setTestResult({ success: false, message: '请先输入API密钥' });
      return;
    }
    if (!fromEmail) {
      setTestResult({ success: false, message: '请先输入发件人邮箱' });
      return;
    }

    setTesting(true);
    setTestResult(null);
    try {
      const response = await fetch('/api/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: [fromEmail],
          subject: '质量整改通知单系统 - 邮件配置测试',
          html: `<div style="padding: 24px; font-family: sans-serif;">
            <h2 style="color: #1e40af; margin-bottom: 12px;">📧 邮件配置测试</h2>
            <p style="color: #334155; line-height: 1.8;">恭喜！如果您收到此邮件，说明您的邮件发送配置正确。</p>
            <p style="color: #334155; line-height: 1.8;">您可以正常使用API邮件发送功能发送整改通知单了。</p>
            <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 16px 0;" />
            <p style="color: #94a3b8; font-size: 12px;">此邮件由质量整改通知单系统自动发送</p>
          </div>`,
          text: '恭喜！如果您收到此邮件，说明您的邮件发送配置正确。您可以正常使用API邮件发送功能了。',
          provider: 'resend',
          apiKey,
          fromEmail,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        const hint = result.hint || result.error || '';
        throw new Error(hint || `HTTP ${response.status}`);
      }

      setTestResult({ success: true, message: '测试邮件发送成功！请检查收件箱。' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '发送失败';
      setTestResult({ success: false, message: `测试失败: ${msg}` });
    } finally {
      setTesting(false);
    }
  };

  const handleTestWecom = async () => {
    if (!wecomWebhookUrl.trim()) {
      setWecomTestResult({ success: false, message: '请先输入Webhook地址' });
      return;
    }
    setWecomTesting(true);
    setWecomTestResult(null);
    try {
      const resp = await fetch(wecomWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msgtype: 'markdown',
          markdown: {
            content: '## 质量整改通知单系统\n> **测试消息**\n> 如果您看到此消息，说明企业微信推送配置正确。\n> 该消息由系统测试发送。',
          },
        }),
      });
      const data = await resp.json();
      if (data.errcode === 0) {
        setWecomTestResult({ success: true, message: '测试消息发送成功！请检查企业微信。' });
      } else {
        setWecomTestResult({ success: false, message: `发送失败：${data.errmsg || '未知错误'}` });
      }
    } catch (err) {
      setWecomTestResult({ success: false, message: `请求失败：${err instanceof Error ? err.message : '网络错误'}` });
    } finally {
      setWecomTesting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Mail className="h-5 w-5 text-blue-900" />
          <div>
            <CardTitle className="text-base">通知推送配置</CardTitle>
            <CardDescription>配置整改通知单的邮件和企业微信推送方式</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Mode Selection */}
        <div className="space-y-2">
          <Label className="text-sm font-medium">发送方式</Label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setEmailMode('api')}
              className={`flex items-center gap-3 p-3 rounded-lg border-2 text-left transition-all ${
                emailMode === 'api'
                  ? 'border-blue-900 bg-blue-50/50'
                  : 'border-muted hover:border-muted-foreground/30'
              }`}
            >
              <div className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
                emailMode === 'api' ? 'bg-blue-900 text-white' : 'bg-muted text-muted-foreground'
              }`}>
                <Mail className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-medium">API发送 (Resend)</div>
                <div className="text-xs text-muted-foreground">通过Resend API直接发送</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setEmailMode('client')}
              className={`flex items-center gap-3 p-3 rounded-lg border-2 text-left transition-all ${
                emailMode === 'client'
                  ? 'border-blue-900 bg-blue-50/50'
                  : 'border-muted hover:border-muted-foreground/30'
              }`}
            >
              <div className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
                emailMode === 'client' ? 'bg-blue-900 text-white' : 'bg-muted text-muted-foreground'
              }`}>
                <Eye className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-medium">仅使用邮箱客户端</div>
                <div className="text-xs text-muted-foreground">打开默认邮箱应用发送</div>
              </div>
            </button>
          </div>
        </div>

        {/* API Mode Settings */}
        {emailMode === 'api' && (
          <div className="space-y-4 p-4 rounded-lg border bg-muted/20">
            <div>
              <Label className="mb-1.5 text-sm">API Key</Label>
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <Input
                    type={showApiKey ? 'text' : 'password'}
                    placeholder="re_xxxxxxxxxxxxx"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                  />
                  <button
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-1.5">
                请在{' '}
                <a href="https://resend.com" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
                  resend.com
                </a>{' '}
                注册并获取API Key（免费额度每月3000封）
              </p>
            </div>

            <div>
              <Label className="mb-1.5 text-sm">发件人邮箱</Label>
              <Input
                type="email"
                placeholder="notice@your-company.com"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
              />
              <p className="text-xs text-muted-foreground mt-1.5">
                使用企业域名邮箱（如 @csci-sd.site），需在 Resend 中完成域名验证
              </p>
            </div>

            <div>
              <Label className="mb-1.5 text-sm">默认收件人 <span className="text-muted-foreground font-normal">（可选）</span></Label>
              <Input
                placeholder="多个邮箱用逗号分隔，发送时可修改"
                value={defaultRecipients}
                onChange={(e) => setDefaultRecipients(e.target.value)}
              />
            </div>
          </div>
        )}

        {/* Client-only Mode */}
        {emailMode === 'client' && (
          <div className="p-4 rounded-lg border bg-blue-50/50 text-sm text-blue-800">
            <p className="font-medium mb-1">📬 邮箱客户端模式</p>
            <p className="text-xs text-blue-700 leading-relaxed">
              使用此模式时，发送邮件将打开您的默认邮箱客户端。请确保已在电脑上配置好企业微信邮箱账户（如通过Outlook、Foxmail等客户端）。
            </p>
          </div>
        )}

        {/* WeChat Work Push Settings */}
        <div className="space-y-3 p-4 rounded-lg border bg-muted/20">
          <div className="flex items-center justify-between">
            <Label className="text-sm font-medium flex items-center gap-2">
              企业微信推送
              <Badge variant={wecomEnabled ? 'default' : 'secondary'} className="text-[10px]">
                {wecomEnabled ? '已启用' : '已禁用'}
              </Badge>
            </Label>
            <button
              type="button"
              onClick={() => setWecomEnabled(!wecomEnabled)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                wecomEnabled ? 'bg-green-600' : 'bg-gray-200'
              }`}
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${wecomEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </div>

          {wecomEnabled && (
            <div className="space-y-3">
              <div>
                <Label className="mb-1.5 text-sm">Webhook 地址</Label>
                <div className="relative">
                  <Input
                    type={showWecomUrl ? 'text' : 'password'}
                    placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxx"
                    value={wecomWebhookUrl}
                    onChange={(e) => setWecomWebhookUrl(e.target.value)}
                  />
                  <button
                    onClick={() => setShowWecomUrl(!showWecomUrl)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showWecomUrl ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground mt-1.5">
                  在企业微信群聊中添加机器人，获取 Webhook 地址
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={handleTestWecom} disabled={wecomTesting || !wecomWebhookUrl}>
                  {wecomTesting ? '发送中...' : '发送测试消息'}
                </Button>
              </div>

              {wecomTestResult && (
                <div className={`flex items-center gap-2 p-3 rounded-md text-sm ${
                  wecomTestResult.success
                    ? 'bg-green-50 text-green-800 border border-green-200'
                    : 'bg-red-50 text-red-800 border border-red-200'
                }`}>
                  {wecomTestResult.success ? <Check className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                  <span>{wecomTestResult.message}</span>
                  <button onClick={() => setWecomTestResult(null)} className="ml-auto opacity-50 hover:opacity-100">✕</button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Info Box */}
        <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-sm">
          <p className="font-medium text-amber-900 mb-2">💡 企业微信邮箱配置说明</p>
          <div className="space-y-2 text-xs text-amber-800 leading-relaxed">
            <div>
              <span className="font-medium">方式一（推荐）：通过API发送</span>
              <ol className="list-decimal list-inside ml-2 mt-1 space-y-0.5 text-amber-700">
                <li>在 Resend.com 注册账号并获取 API Key</li>
                <li>在 Resend 中验证您的企业域名（如 @csci-sd.site）</li>
                <li>验证通过后，即可通过API以企业邮箱名义发送邮件</li>
              </ol>
            </div>
            <div className="pt-1">
              <span className="font-medium">方式二：使用邮箱客户端</span>
              <p className="mt-0.5 text-amber-700">
                点击"发送邮件"时选择"邮件客户端"模式，系统将自动打开您的默认邮箱应用，请确保已在邮箱客户端中配置企业微信邮箱。
              </p>
            </div>
          </div>
        </div>

        {/* Save & Test */}
        <div className="flex flex-wrap gap-2">
          <Button onClick={handleSave} disabled={saving} className="bg-blue-900 hover:bg-blue-800">
            <Save className="h-4 w-4 mr-1.5" />
            {saving ? '保存中...' : '保存设置'}
          </Button>
          {emailMode === 'api' && (
            <Button variant="outline" onClick={handleTestEmail} disabled={testing || !apiKey || !fromEmail}>
              <Mail className="h-4 w-4 mr-1.5" />
              {testing ? '发送中...' : '发送测试邮件'}
            </Button>
          )}
        </div>

        {/* Result */}
        {testResult && (
          <div className={`flex items-center gap-2 p-3 rounded-md text-sm ${
            testResult.success
              ? 'bg-green-50 text-green-800 border border-green-200'
              : 'bg-red-50 text-red-800 border border-red-200'
          }`}>
            {testResult.success ? <Check className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
            <span>{testResult.message}</span>
            <button onClick={() => setTestResult(null)} className="ml-auto opacity-50 hover:opacity-100">✕</button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ==================== Data Management ====================
function DataManagementSection() {
  const [clearConfirm, setClearConfirm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = async () => {
    try {
      const data = await exportData();
      const json = JSON.stringify(data, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `质量整改系统数据备份_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export failed:', err);
      alert('导出失败');
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!data.version) {
        alert('无效的数据文件格式');
        return;
      }

      if (!window.confirm('导入将覆盖现有数据，确定要继续吗？')) {
        return;
      }

      await importData(data);
      alert('数据导入成功！');
      window.location.reload();
    } catch (err) {
      console.error('Import failed:', err);
      alert('导入失败，请检查文件格式');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleClearAll = async () => {
    try {
      await clearNotices();
      await clearEmailLogs();
      setClearConfirm(false);
      alert('所有通知单和邮件记录已清除');
    } catch (err) {
      console.error('Clear failed:', err);
      alert('清除失败');
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5 text-blue-900" />
          <div>
            <CardTitle className="text-base">数据管理</CardTitle>
            <CardDescription>导出、导入和清除系统数据</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Button variant="outline" onClick={handleExport} className="h-auto py-3">
            <Download className="h-5 w-5 mr-2" />
            <div className="text-left">
              <div className="font-medium">导出数据</div>
              <div className="text-xs text-muted-foreground">将所有数据导出为JSON文件</div>
            </div>
          </Button>

          <Button variant="outline" onClick={() => fileInputRef.current?.click()} className="h-auto py-3">
            <Upload className="h-5 w-5 mr-2" />
            <div className="text-left">
              <div className="font-medium">导入数据</div>
              <div className="text-xs text-muted-foreground">从JSON备份文件恢复数据</div>
            </div>
          </Button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          className="hidden"
          onChange={handleImport}
        />

        <Separator />

        <div>
          <Button
            variant="outline"
            onClick={() => setClearConfirm(true)}
            className="text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200"
          >
            <XCircle className="h-4 w-4 mr-1.5" />
            清除所有通知单记录
          </Button>
          <p className="text-xs text-muted-foreground mt-2">
            注意：此操作仅清除通知单和邮件记录，不会删除组织架构和分类设置
          </p>
        </div>

        <AlertDialog open={clearConfirm} onOpenChange={setClearConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>确认清除数据</AlertDialogTitle>
              <AlertDialogDescription>
                此操作将清除所有已保存的通知单和邮件记录。此操作不可撤销。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleClearAll}
                className="bg-red-600 hover:bg-red-700"
              >
                确认清除
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}

// ==================== Sub-project Categories Display ====================
function CategorySection() {
  const [categories, setCategories] = useState<SubProjectCategory[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadCategories() {
      try {
        const cats = await getSubProjectCategories();
        setCategories(cats);
      } catch (err) {
        console.error('Failed to load categories:', err);
      } finally {
        setLoading(false);
      }
    }
    loadCategories();
  }, []);

  const level1 = categories.filter(c => c.level === 1);
  const level2 = categories.filter(c => c.level === 2);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <FolderTree className="h-5 w-5 text-blue-900" />
          <div>
            <CardTitle className="text-base">分部分项工程分类</CardTitle>
            <CardDescription>
              基于GB 55032-2022《建筑与市政工程施工质量控制通用规范》
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
            加载中...
          </div>
        ) : (
          <div className="max-h-[500px] overflow-y-auto">
            <div className="space-y-4">
              {level1.map((cat1) => {
                const children = level2.filter(c2 => c2.parentId === cat1.id);
                return (
                  <div key={cat1.id}>
                    <div className="flex items-center gap-2 p-2 rounded-lg bg-blue-50/50">
                      <span className="text-xs font-mono text-muted-foreground w-12">{cat1.code}</span>
                      <span className="font-medium text-sm">{cat1.name}</span>
                      <Badge variant="outline" className="text-xs">{children.length}项</Badge>
                    </div>
                    {children.length > 0 && (
                      <div className="ml-4 mt-1 space-y-0.5">
                        {children.map((cat2) => (
                          <div key={cat2.id} className="flex items-center gap-2 py-1 px-2 text-sm text-muted-foreground rounded hover:bg-muted/50">
                            <span className="text-xs font-mono w-16">{cat2.code}</span>
                            <span>{cat2.name}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
