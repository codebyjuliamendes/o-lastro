import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../domain/store';
import { resetAllSlices } from '../domain/slice';
import { Link, resolve, usePath, navigate, type RouteDef } from '../router';
import { ROUTES } from '../screens/routes';
import type { Role } from '../domain/types';
import { EmptyState } from '../ui/kit';
import { Icon } from './icons';

const ROLE_LABEL: Record<Role, string> = { adm: 'Administração', adv: 'Advogado', apo: 'Apoio', ops: 'Plataforma' };
type Theme = 'light' | 'dark' | 'hc';
const THEME_LABEL: Record<Theme, string> = { light: 'Claro', dark: 'Escuro', hc: 'Alto contraste' };

function homeFor(role: Role, routes: RouteDef[]): string {
  return routes.filter((r) => r.nav && r.roles.includes(role)).sort((a, b) => (a.nav?.order ?? 99) - (b.nav?.order ?? 99))[0]?.path ?? '/';
}

/** Agrupamento e ícones da navegação por tarefa (a rota declara o grupo antigo; aqui a gente reorganiza o que a pessoa procura). */
const SPEC: Record<string, { section: string; icon: string; label?: string; rank: number }> = {
  '/inicio': { section: 'Hoje', icon: 'home', rank: 1 },
  '/carteira': { section: 'Hoje', icon: 'briefcase', rank: 2 },
  '/agenda': { section: 'Hoje', icon: 'calendar', rank: 3 },
  '/prazos': { section: 'Hoje', icon: 'clock', rank: 4 },
  '/mobile': { section: 'Hoje', icon: 'phone', label: 'Hoje no celular', rank: 5 },
  '/casos/novo': { section: 'Casos', icon: 'plus', rank: 1 },
  '/fila': { section: 'Casos', icon: 'check', rank: 2 },
  '/candidatos': { section: 'Casos', icon: 'list', label: 'Candidatos a prazo', rank: 3 },
  '/revisor': { section: 'Casos', icon: 'sparkles', label: 'Revisor assistivo', rank: 4 },
  '/aprovacoes': { section: 'Casos', icon: 'shield', rank: 5 },
  '/exportacoes': { section: 'Casos', icon: 'download', rank: 6 },
  '/comunicacao': { section: 'Clientes', icon: 'message', rank: 1 },
  '/assinaturas': { section: 'Clientes', icon: 'pen', rank: 2 },
  '/modelos': { section: 'Biblioteca', icon: 'file', rank: 1 },
  '/comparador': { section: 'Biblioteca', icon: 'columns', rank: 2 },
  '/financeiro': { section: 'Gestão', icon: 'dollar', rank: 1 },
  '/processos': { section: 'Gestão', icon: 'briefcase', rank: 2 },
  '/portal': { section: 'Demonstração', icon: 'external', rank: 1 },
};
const SECTION_ORDER = ['Hoje', 'Casos', 'Clientes', 'Biblioteca', 'Gestão', 'Administração', 'Plataforma', 'Privacidade', 'Demonstração'];
const iconFor = (path: string, group: string): string => SPEC[path]?.icon ?? (group === 'Administração' ? (path.includes('usuarios') ? 'users' : path.includes('escritorio') ? 'building' : path.includes('ia') ? 'sparkles' : 'list') : group === 'Plataforma' ? 'server' : group === 'Privacidade' ? 'lock' : 'dot');

const initials = (name: string): string =>
  name
    .replace(/^(Dr|Dra|Sr|Sra)\.?\s+/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

export function AppShell() {
  const { state, me, switchUser, reset } = useApp();
  const path = usePath();
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('lastro.tema') as Theme | null) ?? 'light');
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('lastro.tema', theme);
  }, [theme]);

  const nav = useMemo(() => {
    const sections = new Map<string, { route: RouteDef; label: string; icon: string; rank: number }[]>();
    for (const r of ROUTES.filter((x) => x.nav && x.roles.includes(me.role))) {
      const s = SPEC[r.path];
      const section = s?.section ?? r.nav!.group;
      const item = { route: r, label: s?.label ?? r.nav!.label, icon: iconFor(r.path, r.nav!.group), rank: s?.rank ?? 50 + (r.nav!.order ?? 0) / 1000 };
      sections.set(section, [...(sections.get(section) ?? []), item]);
    }
    const ord = (k: string) => (SECTION_ORDER.includes(k) ? SECTION_ORDER.indexOf(k) : SECTION_ORDER.length);
    return [...sections.entries()].sort((a, b) => ord(a[0]) - ord(b[0])).map(([k, v]) => [k, v.sort((a, b) => a.rank - b.rank)] as const);
  }, [me.role]);

  const hit = resolve(ROUTES, path);
  useEffect(() => {
    if (path === '/' || path === '') navigate(homeFor(me.role, ROUTES));
  }, [path, me.role]);

  useEffect(() => {
    if (hit) document.title = `${hit.route.title} · ${state.tenant.name}`;
  }, [hit, state.tenant.name]);

  const allowed = hit?.route.roles.includes(me.role) ?? false;
  const [navOpen, setNavOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const userRef = useRef<HTMLDivElement>(null);
  useEffect(() => setNavOpen(false), [path]);
  useEffect(() => {
    if (hit && !allowed) navigate(homeFor(me.role, ROUTES));
  }, [hit, allowed, me.role]);
  useEffect(() => {
    if (!userOpen) return;
    const onDown = (e: MouseEvent) => !userRef.current?.contains(e.target as Node) && setUserOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setUserOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [userOpen]);

  const isActive = (p: string) => path === p || path.startsWith(`${p}/`);

  return (
    <div className="app-shell">
      <a className="app-skip" href="#conteudo">
        Ir para o conteúdo
      </a>
      <aside className="app-side" aria-label="Navegação principal">
        <div className="app-brand">
          <span className="app-brand__mark" aria-hidden="true">
            L
          </span>
          <div className="app-brand__text">
            <strong>Lastro</strong>
            <span>{state.tenant.name}</span>
          </div>
          <button type="button" className="app-menubtn" aria-expanded={navOpen} aria-controls="app-nav" onClick={() => setNavOpen((v) => !v)}>
            {navOpen ? 'Fechar' : 'Menu'}
          </button>
        </div>
        <nav id="app-nav" className={navOpen ? 'app-nav--open' : undefined}>
          {nav.map(([section, items]) => (
            <div key={section} className="app-navgroup">
              <p className="app-navgroup__title">{section}</p>
              <ul>
                {items.map((it) => (
                  <li key={it.route.path}>
                    <Link to={it.route.path} aria-current={isActive(it.route.path) ? 'page' : undefined} className="app-navlink">
                      <Icon name={it.icon} />
                      <span>{it.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
      <div className="app-main">
        <header className="app-top">
          <p className="app-demo" role="note">
            <span className="app-demo__dot" aria-hidden="true" />
            Demonstração com dados sintéticos
          </p>
          <div className="app-user" ref={userRef}>
            <button type="button" className="app-user__btn" aria-expanded={userOpen} aria-controls="app-user-panel" onClick={() => setUserOpen((v) => !v)}>
              <span className="app-avatar" aria-hidden="true">
                {initials(me.name)}
              </span>
              <span className="app-user__who">
                <strong>{me.name}</strong>
                <span>{ROLE_LABEL[me.role]}</span>
              </span>
              <Icon name="chevron" size={16} />
            </button>
            {userOpen && (
              <div id="app-user-panel" className="app-user__panel" role="group" aria-label="Perfil e preferências">
                <label className="app-field">
                  <span className="app-label">Entrar como</span>
                  <select className="app-select" value={me.id} onChange={(e) => switchUser(e.target.value)}>
                    {state.members
                      .filter((m) => m.active)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({ROLE_LABEL[m.role]})
                        </option>
                      ))}
                  </select>
                </label>
                <label className="app-field">
                  <span className="app-label">Tema</span>
                  <select className="app-select" value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
                    {(Object.keys(THEME_LABEL) as Theme[]).map((t) => (
                      <option key={t} value={t}>
                        {THEME_LABEL[t]}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="app-hint">Regras que valem aqui como no produto: a IA sugere e pessoas decidem; sem página citada não é fato; só a última versão aprovada é exportada.</p>
                <button
                  type="button"
                  className="app-linkbtn"
                  onClick={() => {
                    if (window.confirm('Restaurar a demonstração apaga as alterações feitas aqui. Continuar?')) {
                      reset();
                      resetAllSlices();
                      setUserOpen(false);
                      navigate(homeFor('adv', ROUTES));
                    }
                  }}
                >
                  Restaurar demonstração
                </button>
              </div>
            )}
          </div>
        </header>
        <main id="conteudo" className="app-content" tabIndex={-1}>
          {!hit ? (
            <EmptyState title="Página não encontrada" hint="O endereço não existe nesta demonstração." action={<Link to={homeFor(me.role, ROUTES)}>Voltar ao início</Link>} />
          ) : !allowed ? (
            <EmptyState title="Seu perfil não acessa esta tela" hint={`Você está como ${ROLE_LABEL[me.role]}. Troque o perfil no menu do canto superior para ver outra visão.`} action={<Link to={homeFor(me.role, ROUTES)}>Ir para o início do meu perfil</Link>} />
          ) : (
            hit.route.render(hit.params)
          )}
        </main>
      </div>
    </div>
  );
}
