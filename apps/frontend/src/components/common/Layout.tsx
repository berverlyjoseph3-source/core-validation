import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Menu,
  MessageSquare,
  CalendarDays,
  X,
  LayoutDashboard,
  Gauge,
  Bot,
  CreditCard,
  BarChart3,
  Settings,
  LogOut,
  User,
  Bell,
  ChevronDown,
  Sun,
  Moon,
  Shield,
  Search,
  Sparkles,
  Gift,
  Users,
  Briefcase,
  Target,
} from 'lucide-react';
import { useAuthStore } from '../../store/auth.store';
import { useWorkspacePlan } from '../../store/plan.store';

interface NavItem {
  name: string;
  href: string;
  icon: React.ReactNode;
  adminOnly?: boolean;
}

const navItems: NavItem[] = [
  { name: 'Dashboard', href: '/dashboard', icon: <LayoutDashboard className="h-5 w-5" /> },
  { name: 'CRM', href: '/crm', icon: <Briefcase className="h-5 w-5" /> },
  { name: 'Leads', href: '/leads', icon: <Target className="h-5 w-5" /> },
  { name: 'Messages', href: '/messages', icon: <MessageSquare className="h-5 w-5" /> },
  { name: 'Appointments', href: '/appointments', icon: <CalendarDays className="h-5 w-5" /> },
  { name: 'Team', href: '/team', icon: <Users className="h-5 w-5" /> },
  { name: 'Reports', href: '/dashboards', icon: <Gauge className="h-5 w-5" /> },
  { name: 'AI Agents', href: '/agents', icon: <Bot className="h-5 w-5" /> },
  { name: 'Analytics', href: '/analytics', icon: <BarChart3 className="h-5 w-5" /> },
  { name: 'Billing', href: '/billing', icon: <CreditCard className="h-5 w-5" /> },
  { name: 'Settings', href: '/settings', icon: <Settings className="h-5 w-5" /> },
  { name: 'Admin', href: '/admin', icon: <Shield className="h-5 w-5" />, adminOnly: true },
];

interface LayoutProps {
  children: React.ReactNode;
  showNavbar?: boolean;
  showFooter?: boolean;
}

const getPlanBadgeColor = (planId?: string) => {
  switch (planId) {
    case 'FREE': return 'bg-secondary-700 text-secondary-300';
    case 'STARTER': return 'bg-blue-500/20 text-blue-300';
    case 'PROFESSIONAL': return 'bg-primary-500/20 text-primary-300';
    case 'ENTERPRISE': return 'bg-pink-500/20 text-pink-300';
    default: return 'bg-secondary-700 text-secondary-300';
  }
};

export const Layout: React.FC<LayoutProps> = ({
  children,
  showNavbar = true,
  showFooter = true,
}) => {
  const { user, isAuthenticated, logout } = useAuthStore();
  const plan = useWorkspacePlan();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [notifications] = useState<Array<{ id: string; message: string; read: boolean }>>([]);

  useEffect(() => {
    setMobileSidebarOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const savedTheme = localStorage.getItem('theme');
    const isDark = savedTheme !== 'light';
    setIsDarkMode(isDark);
    document.documentElement.classList.toggle('dark', isDark);
  }, []);

  const toggleTheme = () => {
    const newDarkMode = !isDarkMode;
    setIsDarkMode(newDarkMode);
    localStorage.setItem('theme', newDarkMode ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', newDarkMode);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const filteredNavItems = navItems.filter((item) => {
    if (item.adminOnly && user?.role !== 'ADMIN') return false;
    return true;
  });

  const getInitials = (name?: string | null, email?: string) => {
    if (name && name.length > 0) return name.charAt(0).toUpperCase();
    return email?.charAt(0).toUpperCase() || 'U';
  };

  const isActive = (href: string) =>
    location.pathname === href || location.pathname.startsWith(href + '/');

  if (!showNavbar) {
    return (
      <div className="min-h-screen bg-white dark:bg-secondary-900">
        <main>{children}</main>
        {showFooter && (
          <footer className="bg-white dark:bg-surface-card border-t border-secondary-200 dark:border-surface-border mt-auto">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
              <p className="text-center text-sm text-secondary-500 dark:text-secondary-400">
                © {new Date().getFullYear()} Beverly Technologies. All rights reserved.
              </p>
            </div>
          </footer>
        )}
      </div>
    );
  }

  const SidebarContent = (
    <div className="flex h-full flex-col">
      {/* Logo */}
      <Link to="/dashboard" className="flex items-center gap-2.5 px-5 pt-6 pb-5">
        <div className="w-9 h-9 rounded-xl bg-brand-gradient flex items-center justify-center shadow-glow shrink-0">
          <span className="text-white font-bold text-base">B</span>
        </div>
        <div className="leading-tight">
          <p className="font-bold text-white text-[15px] tracking-tight">BEVERLY</p>
          <p className="text-[10px] font-medium text-secondary-400 tracking-[0.2em]">TECHNOLOGIES</p>
        </div>
      </Link>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto px-3 space-y-1">
        {filteredNavItems.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.name}
              to={item.href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 ${
                active
                  ? 'nav-active'
                  : 'text-secondary-300 hover:bg-surface-raised hover:text-white'
              }`}
            >
              {item.icon}
              {item.name}
            </Link>
          );
        })}
      </nav>

      {/* Upgrade card */}
      {plan && plan !== 'ENTERPRISE' && (
        <div className="mx-3 mb-4 rounded-2xl bg-brand-gradient-radial bg-surface-raised border border-primary-500/30 p-4">
          <Sparkles className="h-5 w-5 text-primary-300 mb-2" />
          <p className="text-sm font-semibold text-white">Upgrade Plan</p>
          <p className="text-xs text-secondary-400 mb-3">Unlock more features</p>
          <Link
            to="/billing"
            className="block text-center text-sm font-semibold text-white bg-brand-gradient rounded-lg py-2 hover:brightness-110 transition-all shadow-glow"
          >
            Upgrade Now
          </Link>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-white dark:bg-secondary-900 md:flex">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-secondary-900 dark:bg-surface-card border-r border-secondary-800 dark:border-surface-border z-40">
        {SidebarContent}
      </aside>

      {/* Mobile sidebar */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileSidebarOpen(false)} />
          <aside className="relative w-64 h-full bg-secondary-900 dark:bg-surface-card border-r border-surface-border">
            <button
              onClick={() => setMobileSidebarOpen(false)}
              className="absolute top-5 right-4 text-secondary-400 hover:text-white"
              aria-label="Close sidebar"
            >
              <X className="h-5 w-5" />
            </button>
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main column */}
      <div className="flex-1 md:pl-64 flex flex-col min-h-screen">
        {/* Topbar */}
        <header className="sticky top-0 z-30 bg-white/80 dark:bg-secondary-900/80 backdrop-blur border-b border-secondary-200 dark:border-surface-border">
          <div className="flex items-center gap-3 px-4 sm:px-6 h-16">
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="md:hidden p-2 -ml-2 rounded-lg text-secondary-500 dark:text-secondary-400 hover:bg-secondary-100 dark:hover:bg-surface-raised"
              aria-label="Open sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Search */}
            <div className="hidden sm:flex items-center gap-2 flex-1 max-w-md bg-secondary-100 dark:bg-surface-card border border-transparent dark:border-surface-border rounded-xl px-3 py-2">
              <Search className="h-4 w-4 text-secondary-400" />
              <input
                type="text"
                placeholder="Search anything..."
                className="bg-transparent text-sm outline-none w-full text-secondary-700 dark:text-secondary-200 placeholder:text-secondary-400"
              />
            </div>

            <div className="flex-1 sm:hidden" />

            <div className="flex items-center gap-1.5 ml-auto">
              <button
                className="p-2 rounded-lg text-secondary-500 dark:text-secondary-400 hover:bg-secondary-100 dark:hover:bg-surface-raised transition-colors hidden sm:inline-flex"
                aria-label="Gifts and rewards"
              >
                <Gift className="h-5 w-5" />
              </button>

              <button
                onClick={toggleTheme}
                className="p-2 rounded-lg text-secondary-500 dark:text-secondary-400 hover:bg-secondary-100 dark:hover:bg-surface-raised transition-colors"
                aria-label="Toggle theme"
              >
                {isDarkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
              </button>

              <button
                className="p-2 rounded-lg text-secondary-500 dark:text-secondary-400 hover:bg-secondary-100 dark:hover:bg-surface-raised transition-colors relative"
                aria-label="Notifications"
              >
                <Bell className="h-5 w-5" />
                {notifications.filter((n) => !n.read).length > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-error rounded-full ring-2 ring-white dark:ring-secondary-900" />
                )}
              </button>

              {isAuthenticated && user && (
                <div className="relative ml-1">
                  <button
                    onClick={() => setUserMenuOpen(!userMenuOpen)}
                    className="flex items-center gap-2 p-1 pr-2 rounded-lg hover:bg-secondary-100 dark:hover:bg-surface-raised transition-colors"
                    aria-label="User menu"
                  >
                    <div className="w-8 h-8 bg-brand-gradient rounded-full flex items-center justify-center text-white font-medium text-sm">
                      {getInitials(user.name, user.email)}
                    </div>
                    <div className="hidden lg:block text-left">
                      <p className="text-sm font-medium text-secondary-900 dark:text-white leading-tight">
                        {user.name || user.email?.split('@')[0] || 'User'}
                      </p>
                      <p className="text-xs text-secondary-500 dark:text-secondary-400 leading-tight">
                        {plan ?? '…'} Plan
                      </p>
                    </div>
                    <ChevronDown className="h-4 w-4 text-secondary-400 hidden lg:block" />
                  </button>

                  {userMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)} />
                      <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-surface-card rounded-xl shadow-lg dark:shadow-card-dark border border-secondary-200 dark:border-surface-border z-50 overflow-hidden">
                        <div className="p-4 border-b border-secondary-200 dark:border-surface-border">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-brand-gradient rounded-full flex items-center justify-center text-white font-medium text-lg">
                              {getInitials(user.name, user.email)}
                            </div>
                            <div>
                              <p className="font-medium text-secondary-900 dark:text-white">
                                {user.name || user.email?.split('@')[0] || 'User'}
                              </p>
                              <p className="text-sm text-secondary-500 dark:text-secondary-400">
                                {user.email || ''}
                              </p>
                            </div>
                          </div>
                          <div className="mt-3">
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getPlanBadgeColor(plan ?? undefined)}`}>
                              {plan ?? '…'} Plan
                            </span>
                          </div>
                        </div>

                        <div className="py-2">
                          <Link
                            to="/profile"
                            className="flex items-center gap-3 px-4 py-2 text-sm text-secondary-700 dark:text-secondary-300 hover:bg-secondary-100 dark:hover:bg-surface-raised transition-colors"
                            onClick={() => setUserMenuOpen(false)}
                          >
                            <User className="h-4 w-4" />
                            Your Profile
                          </Link>
                          <Link
                            to="/settings"
                            className="flex items-center gap-3 px-4 py-2 text-sm text-secondary-700 dark:text-secondary-300 hover:bg-secondary-100 dark:hover:bg-surface-raised transition-colors"
                            onClick={() => setUserMenuOpen(false)}
                          >
                            <Settings className="h-4 w-4" />
                            Settings
                          </Link>
                          {user.role === 'ADMIN' && (
                            <Link
                              to="/admin"
                              className="flex items-center gap-3 px-4 py-2 text-sm text-secondary-700 dark:text-secondary-300 hover:bg-secondary-100 dark:hover:bg-surface-raised transition-colors"
                              onClick={() => setUserMenuOpen(false)}
                            >
                              <Shield className="h-4 w-4" />
                              Admin Panel
                            </Link>
                          )}
                        </div>

                        <div className="border-t border-secondary-200 dark:border-surface-border py-2">
                          <button
                            onClick={handleLogout}
                            className="flex items-center gap-3 w-full px-4 py-2 text-sm text-error hover:bg-error/10 transition-colors"
                          >
                            <LogOut className="h-4 w-4" />
                            Sign out
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 px-4 sm:px-6 py-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>

        {/* Footer */}
        {showFooter && (
          <footer className="border-t border-secondary-200 dark:border-surface-border">
            <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6">
              <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
                <p className="text-sm text-secondary-500 dark:text-secondary-400">
                  © {new Date().getFullYear()} Beverly Technologies. All rights reserved.
                </p>
                <div className="flex gap-6">
                  <a href="/terms" className="text-sm text-secondary-500 hover:text-primary-500 dark:text-secondary-400 dark:hover:text-primary-400 transition-colors">Terms</a>
                  <a href="/privacy" className="text-sm text-secondary-500 hover:text-primary-500 dark:text-secondary-400 dark:hover:text-primary-400 transition-colors">Privacy</a>
                  <a href="/security" className="text-sm text-secondary-500 hover:text-primary-500 dark:text-secondary-400 dark:hover:text-primary-400 transition-colors">Security</a>
                  <a href="/support" className="text-sm text-secondary-500 hover:text-primary-500 dark:text-secondary-400 dark:hover:text-primary-400 transition-colors">Support</a>
                </div>
              </div>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
};

export default Layout;
