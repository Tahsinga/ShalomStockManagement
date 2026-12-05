import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import * as Collapsible from '@radix-ui/react-collapsible';
import { ChevronDown, LogOut, PanelLeft, Search, Bell, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth';
import { NAV, SEARCH_INDEX } from './nav';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/misc';

// Class strings copied from the live site's sidebar (shadcn/ui sidebar).
const MENU_BTN =
  'peer/menu-button w-full overflow-hidden rounded-md p-2 text-left outline-none ring-sidebar-ring transition-[width,height,padding] focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground h-8 text-sm';
const SUB_LINK =
  'h-7 min-w-0 -translate-x-px overflow-hidden rounded-md px-2 outline-none ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0 flex items-center gap-2 text-sm';
const ACTIVE = 'bg-sidebar-accent text-sidebar-primary font-medium';

export function Logo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <div className={cn('rounded-lg bg-primary flex items-center justify-center', size === 'lg' ? 'w-16 h-16 rounded-xl' : 'w-10 h-10')}>
      <span className={cn('text-primary-foreground font-bold', size === 'lg' ? 'text-2xl' : 'text-lg')}>
        C<span className="text-blue-700">N</span>
      </span>
    </div>
  );
}

function Sidebar({ collapsed }: { collapsed: boolean }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const activeGroup = NAV.find((g) => g.items?.some((i) => i.url === pathname))?.title;
  const [open, setOpen] = useState<Record<string, boolean>>({});

  return (
    <div
      className={cn(
        'group peer hidden text-sidebar-foreground md:block transition-[width] duration-200 ease-linear',
        collapsed ? 'w-0' : 'w-[16rem]',
      )}
    >
      <div
        className={cn(
          'fixed inset-y-0 z-10 hidden h-svh w-[16rem] transition-[left] duration-200 ease-linear md:flex',
          collapsed ? '-left-[16rem]' : 'left-0',
        )}
      >
        <div className="flex h-full w-full flex-col bg-sidebar">
          <div className="flex flex-col gap-2 p-4 border-b border-sidebar-border">
            <div className="flex items-center gap-3">
              <Logo />
              <div>
                <h2 className="font-bold text-sidebar-foreground">
                  Crunch<span className="text-primary">Num</span>
                </h2>
                <p className="text-xs text-sidebar-foreground/60">POS Admin</p>
              </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto px-2 [scrollbar-width:thin] [scrollbar-color:hsl(var(--sidebar-accent))_transparent]">
            <div className="relative flex w-full min-w-0 flex-col p-2">
              <div className="w-full text-sm">
                <ul className="flex w-full min-w-0 flex-col gap-1">
                  {NAV.map((g) => {
                    const Icon = g.icon;
                    if (!g.items) {
                      return (
                        <li key={g.title} className="group/menu-item relative">
                          <Link to={g.url} className={cn(MENU_BTN, 'flex items-center gap-3', pathname === g.url && ACTIVE)}>
                            <Icon className="h-4 w-4" />
                            <span>{g.title}</span>
                          </Link>
                        </li>
                      );
                    }
                    const isOpen = open[g.title] ?? false;
                    return (
                      <li key={g.title} className="group/menu-item relative">
                        <Collapsible.Root open={isOpen} onOpenChange={(o) => setOpen({ ...open, [g.title]: o })}>
                          <Collapsible.Trigger asChild>
                            <button
                              type="button"
                              className={cn(MENU_BTN, 'flex items-center gap-2 w-full justify-between', activeGroup === g.title && 'bg-sidebar-accent text-sidebar-primary')}
                            >
                              <span className="flex items-center gap-3">
                                <Icon className="h-4 w-4" />
                                <span>{g.title}</span>
                              </span>
                              <ChevronDown className={cn('h-4 w-4 transition-transform', isOpen && 'rotate-180')} />
                            </button>
                          </Collapsible.Trigger>
                          <Collapsible.Content>
                            <ul className="mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-l border-sidebar-border px-2.5 py-0.5 mt-1">
                              {g.items.map((item) => {
                                const SubIcon = item.icon;
                                const active = pathname === item.url;
                                return (
                                  <li key={item.url}>
                                    <Link to={item.url} className={cn(SUB_LINK, active ? ACTIVE : 'text-sidebar-foreground')}>
                                      <SubIcon className="h-3.5 w-3.5" />
                                      <span>{item.title}</span>
                                    </Link>
                                  </li>
                                );
                              })}
                            </ul>
                          </Collapsible.Content>
                        </Collapsible.Root>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 p-2 border-t border-sidebar-border">
            <ul className="flex w-full min-w-0 flex-col gap-1">
              <li className="group/menu-item relative">
                <button
                  type="button"
                  className={cn(MENU_BTN, 'flex items-center gap-3 text-destructive cursor-pointer')}
                  onClick={() => signOut().then(() => navigate('/login'))}
                >
                  <LogOut className="h-4 w-4" />
                  <span>Log Out</span>
                </button>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

/** "Search anything in the app..." box: jumps to any page by name. */
function AppSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const results = useMemo(
    () => (q.trim() ? SEARCH_INDEX.filter((i) => `${i.title} ${i.group}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8) : []),
    [q],
  );
  const go = (url: string) => {
    navigate(url);
    setQ('');
    setOpen(false);
    inputRef.current?.blur();
  };
  return (
    <div className="relative hidden md:block w-64">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          ref={inputRef}
          className="w-full pl-9 bg-muted/50"
          placeholder="Search anything in the app..."
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => e.key === 'Enter' && results[0] && go(results[0].url)}
        />
      </div>
      {open && results.length > 0 && (
        <div className="absolute top-full mt-1 w-full rounded-md border bg-popover text-popover-foreground shadow-md z-50 p-1">
          {results.map((r) => {
            const Icon = r.icon;
            return (
              <button
                key={r.url}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted text-left"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(r.url)}
              >
                <Icon className="h-4 w-4 text-muted-foreground" />
                <span className="flex-1">{r.title}</span>
                {r.group && <span className="text-xs text-muted-foreground">{r.group}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const navigate = useNavigate();
  const { session, signOut } = useAuth();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="topbar-btn inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium transition-colors h-10 px-4 py-2 gap-2 flex-shrink-0"
        >
          <div className="h-8 w-8 rounded-full bg-primary flex items-center justify-center flex-shrink-0">
            <User className="h-4 w-4 text-primary-foreground" />
          </div>
          <span className="hidden md:inline-block">Admin</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-1">
        <div className="px-2 py-1.5 text-sm">
          <p className="font-semibold">Admin</p>
          <p className="text-xs text-muted-foreground truncate">{session?.user?.email}</p>
        </div>
        <div className="-mx-1 my-1 h-px bg-muted" />
        <button className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted" onClick={() => navigate('/profile')}>
          <User className="h-4 w-4" /> Edit Profile
        </button>
        <button
          className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-destructive hover:bg-muted"
          onClick={() => signOut().then(() => navigate('/login'))}
        >
          <LogOut className="h-4 w-4" /> Log Out
        </button>
      </PopoverContent>
    </Popover>
  );
}

export default function Layout() {
  const [collapsed, setCollapsed] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    document.querySelector('main')?.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="flex min-h-svh w-full">
      <div className="min-h-screen flex w-full relative">
        <Sidebar collapsed={collapsed} />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-16 border-b border-border bg-card flex items-center justify-between px-4 sticky top-0 z-10">
            <div className="flex items-center gap-4 min-w-0">
              <button
                type="button"
                className="topbar-btn inline-flex items-center justify-center rounded-md h-9 w-9 flex-shrink-0 transition-colors"
                onClick={() => setCollapsed(!collapsed)}
              >
                <PanelLeft className="h-4 w-4" />
                <span className="sr-only">Toggle Sidebar</span>
              </button>
              <AppSearch />
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button type="button" className="topbar-btn inline-flex items-center justify-center rounded-md h-10 w-10 relative flex-shrink-0 transition-colors">
                <Bell className="h-5 w-5" />
              </button>
              <UserMenu />
            </div>
          </header>
          <main className="flex-1 p-6 overflow-auto">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
