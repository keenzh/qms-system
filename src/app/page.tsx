'use client';

import { useState, useEffect } from 'react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SettingsPage } from '@/components/settings-page';
import { LoginPage } from '@/components/login-page';
import { AuthProvider, useAuth } from '@/lib/auth-context';
import {
  Building2, ClipboardCheck, FileText, BarChart3, Settings,
  LogOut, Shield, Lock, LayoutDashboard, AlertTriangle,
  BookOpen, Package, FileBarChart2
} from 'lucide-react';

function getRoleBadgeClass(role: string): string {
  switch (role) {
    case 'company_admin': return 'bg-blue-100 text-blue-800';
    case 'tech_dept': return 'bg-green-100 text-green-800';
    case 'division_user': return 'bg-orange-100 text-orange-800';
    case 'project_user': return 'bg-purple-100 text-purple-800';
    default: return 'bg-gray-100 text-gray-800';
  }
}

function AppContent() {
  const { user, logout, hasPermission, token } = useAuth();
  const [activeTab, setActiveTab] = useState('home');
  const canManageSettings = hasPermission('manage_settings');
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{success: boolean; message: string} | null>(null);

  useEffect(() => {
    if (!canManageSettings && activeTab === 'settings') {
      setActiveTab('home');
    }
  }, []);

  const qmsModules = [
    { title: '质量检查管理', desc: '质量巡检、专项检查、验收检查', icon: ClipboardCheck, color: 'text-blue-600 bg-blue-50', comingSoon: false },
    { title: '质量计划管理', desc: '质量计划编制、审批、执行跟踪', icon: BookOpen, color: 'text-emerald-600 bg-emerald-50', comingSoon: true },
    { title: '材料管理', desc: '材料进场检验、台账管理', icon: Package, color: 'text-amber-600 bg-amber-50', comingSoon: true },
    { title: '质量报表', desc: '质量指标统计、趋势分析、报表导出', icon: FileBarChart2, color: 'text-violet-600 bg-violet-50', comingSoon: true },
    { title: '文档管理', desc: '质量文件归档、规范标准库', icon: FileText, color: 'text-cyan-600 bg-cyan-50', comingSoon: true },
    { title: '整改通知单', desc: '跳转至质量整改通知单开具系统', icon: AlertTriangle, color: 'text-red-600 bg-red-50', comingSoon: false, external: true },
  ];

  return (
    <div className="min-h-screen bg-gray-50/50">
      {/* Header */}
      <header className="bg-white border-b sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/cscec_logo.png" alt="CSCEC" className="w-9 h-9 object-contain" onError={(e) => { const t = e.target as HTMLImageElement; if (!t.dataset.retried) { t.dataset.retried = '1'; t.src = '/logo.svg'; } else { t.style.display = 'none'; } }} />
            <div>
              <h1 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <Building2 className="h-4 w-4 text-blue-900" />
                质量管理系统
              </h1>
              <p className="text-[10px] text-gray-500 hidden sm:block">Quality Management System</p>
            </div>
          </div>
          {user && (
            <div className="flex items-center gap-3">
              <div className="text-right hidden sm:block">
                <div className="text-sm font-medium text-gray-700">{user.display_name}</div>
                <Badge variant="secondary" className={`text-[10px] px-1.5 py-0 ${getRoleBadgeClass(user.role)}`}>
                  <Shield className="h-3 w-3 mr-1" />
                  {user.role_display}
                </Badge>
              </div>
              <Button variant="ghost" size="sm" onClick={() => { setChangePwOpen(true); setOldPw(''); setNewPw(''); setConfirmPw(''); setPwMsg(null); }} className="text-gray-500 hover:text-blue-600" title="修改密码">
                <Lock className="h-4 w-4" />
                <span className="hidden sm:inline ml-1.5">修改密码</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={logout} className="text-gray-500 hover:text-red-600">
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline ml-1.5">退出</span>
              </Button>
            </div>
          )}
        </div>
      </header>

      {/* Change Password Dialog */}
      {changePwOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setChangePwOpen(false)}>
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 shadow-lg" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-1">修改密码</h3>
            <p className="text-sm text-muted-foreground mb-4">请输入原密码和新密码</p>
            <div className="space-y-4">
              <div>
                <Label className="mb-1.5">原密码 <span className="text-red-500">*</span></Label>
                <Input type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} placeholder="请输入当前密码" />
              </div>
              <div>
                <Label className="mb-1.5">新密码 <span className="text-red-500">*</span></Label>
                <Input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="请输入新密码（至少6位）" />
              </div>
              <div>
                <Label className="mb-1.5">确认新密码 <span className="text-red-500">*</span></Label>
                <Input type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} placeholder="请再次输入新密码" />
              </div>
              {pwMsg && (
                <div className={`flex items-center gap-2 p-3 rounded-md text-sm ${pwMsg.success ? 'bg-green-50 text-green-800 border border-green-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
                  <span>{pwMsg.message}</span>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setChangePwOpen(false)}>取消</Button>
                <Button onClick={async () => {
                  if (!oldPw || !newPw || !confirmPw) { setPwMsg({success: false, message: '请填写所有字段'}); return; }
                  if (newPw.length < 6) { setPwMsg({success: false, message: '新密码长度不能少于6位'}); return; }
                  if (newPw !== confirmPw) { setPwMsg({success: false, message: '两次输入的新密码不一致'}); return; }
                  try {
                    const resp = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'change_password', token, old_password: oldPw, new_password: newPw }), });
                    const data = await resp.json();
                    if (data.error) { setPwMsg({success: false, message: data.error}); return; }
                    setPwMsg({success: true, message: '密码修改成功'});
                    setTimeout(() => setChangePwOpen(false), 1500);
                  } catch { setPwMsg({success: false, message: '修改失败，请重试'}); }
                }} disabled={!oldPw || !newPw || !confirmPw} className="bg-blue-900 hover:bg-blue-800">
                  确认修改
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab Navigation */}
      <div className="bg-white border-b">
        <div className="max-w-6xl mx-auto px-4">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="w-full h-11 rounded-none bg-transparent p-0 gap-0 border-b-0">
              <TabsTrigger value="home" className="flex-1 rounded-none border-b-2 border-transparent data-[state=active]:border-blue-900 data-[state=active]:bg-transparent data-[state=active]:shadow-none gap-1.5">
                <LayoutDashboard className="h-4 w-4" />
                <span className="hidden sm:inline">首页</span>
              </TabsTrigger>
              <TabsTrigger value="inspection" className="flex-1 rounded-none border-b-2 border-transparent data-[state=active]:border-blue-900 data-[state=active]:bg-transparent data-[state=active]:shadow-none gap-1.5">
                <ClipboardCheck className="h-4 w-4" />
                <span className="hidden sm:inline">质量检查</span>
              </TabsTrigger>
              {canManageSettings && (
                <TabsTrigger value="settings" className="flex-1 rounded-none border-b-2 border-transparent data-[state=active]:border-blue-900 data-[state=active]:bg-transparent data-[state=active]:shadow-none gap-1.5">
                  <Settings className="h-4 w-4" />
                  <span className="hidden sm:inline">系统设置</span>
                </TabsTrigger>
              )}
            </TabsList>
          </Tabs>
        </div>
      </div>

      {/* Tab Content */}
      <main className="max-w-6xl mx-auto px-4 py-6">
        {activeTab === 'home' && (
          <div className="space-y-6">
            {/* Welcome Card */}
            <Card>
              <CardContent className="py-6">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-blue-900 text-white flex items-center justify-center text-xl font-bold">
                    {user?.display_name?.charAt(0) || '?'}
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold">欢迎回来，{user?.display_name || '用户'}</h2>
                    <p className="text-sm text-muted-foreground">
                      角色：{user?.role_display} {user?.division_id ? '· 事业部' : ''} {user?.project_id ? '· 项目部' : ''}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Module Cards */}
            <div>
              <h3 className="text-base font-semibold mb-4">功能模块</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {qmsModules.map((mod) => (
                  <Card key={mod.title} className="hover:shadow-md transition-shadow cursor-pointer" onClick={() => {
                    if (mod.external) {
                      window.open('https://q-notice.csci-sd.site', '_blank');
                    } else if (!mod.comingSoon) {
                      setActiveTab('inspection');
                    }
                  }}>
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <div className={`w-10 h-10 rounded-lg ${mod.color} flex items-center justify-center`}>
                          <mod.icon className="h-5 w-5" />
                        </div>
                        {mod.comingSoon && (
                          <Badge variant="outline" className="text-xs text-muted-foreground">即将上线</Badge>
                        )}
                        {mod.external && (
                          <Badge variant="outline" className="text-xs text-blue-600 border-blue-200">外部链接</Badge>
                        )}
                      </div>
                      <CardTitle className="text-sm mt-2">{mod.title}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <CardDescription className="text-xs">{mod.desc}</CardDescription>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'inspection' && (
          <Card>
            <CardContent className="py-12">
              <div className="text-center text-muted-foreground">
                <ClipboardCheck className="h-12 w-12 mx-auto mb-3 opacity-30" />
                <h3 className="text-lg font-medium mb-1">质量检查管理</h3>
                <p className="text-sm">此模块正在开发中，敬请期待</p>
              </div>
            </CardContent>
          </Card>
        )}

        {activeTab === 'settings' && canManageSettings && <SettingsPage />}
      </main>
    </div>
  );
}

export default function Home() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}

function AuthGate() {
  const { isAuthenticated, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <Building2 className="h-8 w-8 text-blue-900 mx-auto mb-3 animate-pulse" />
          <p className="text-sm text-gray-500">加载中...</p>
        </div>
      </div>
    );
  }
  if (!isAuthenticated) return <LoginPage />;
  return <AppContent />;
}
