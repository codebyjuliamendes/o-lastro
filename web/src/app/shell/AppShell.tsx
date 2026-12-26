import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../domain/store';
import { resetAllSlices } from '../domain/slice';
import { Link, resolve, usePath, navigate, type RouteDef } from '../router';
import { ROUTES } from '../screens/routes';
import type { Role } from '../domain/types';
import { EmptyState } from '../../components';
import { Icon } from './icons';

const ROLE_LABEL: Record<Role, string> = { adm: 'Administração', adv: 'Advogado', apo: 'Apoio', ops: 'Plataforma' };
type Theme = 'light' | 'dark' | 'hc';
const THEME_LABEL: Record<Theme, string> = { light: 'Claro', dark: 'Escuro', hc: 'Alto contraste' };

/** Lê o tema salvo; valor ausente, inválido ou armazenamento bloqueado caem em "claro". */
function readTheme(): Theme {
  try {
    const v = localStorage.getItem('lastro.tema');
    return v === 'light' || v === 'dark' || v === 'hc' ? v : 'light';
  } catch {
    return 'light';
  }
}

function homeFor(role: Role, routes: RouteDef[]): string {
  return routes.filter((r) => r.nav && r.roles.includes(role)).sort((a, b) => (a.nav?.order ?? 99) - (b.nav?.order ?? 99))[0]?.path ?? '/';
}

/** Navegação enxuta: poucos destinos diários à vista; o resto fica recolhido em grupos por tarefa (abre sozinho quando a tela ativa está nele). */
const SPEC: Record<string, { section: string; icon: string; label?: string; rank: number; primary?: boolean }> = {
  '/inicio': { section: 'Hoje', icon: 'home', rank: 1, primary: true },
  '/carteira': { section: 'Hoje', icon: 'briefcase', label: 'Casos', rank: 2, primary: true },
  '/agenda': { section: 'Hoje', icon: 'calendar', rank: 3, primary: true },
  '/prazos': { section: 'Hoje', icon: 'clock', rank: 4, primary: true },
  '/fila': { section: 'Conferir e aprovar', icon: 'check', rank: 1 },
  '/candidatos': { section: 'Conferir e aprovar', icon: 'list', label: 'Candidatos a prazo', rank: 2 },
  '/revisor': { section: 'Conferir e aprovar', icon: 'sparkles', label: 'Revisor assistivo', rank: 3 },
  '/aprovacoes': { section: 'Conferir e aprovar', icon: 'shield', rank: 4 },
  '/exportacoes': { section: 'Conferir e aprovar', icon: 'download', rank: 5 },
  '/comunicacao': { section: 'Clientes', icon: 'message', rank: 1 },
  '/assinaturas': { section: 'Clientes', icon: 'pen', rank: 2 },
  '/modelos': { section: 'Modelos', icon: 'file', rank: 1 },
  '/comparador': { section: 'Modelos', icon: 'columns', rank: 2 },
  '/financeiro': { section: 'Gestão', icon: 'dollar', rank: 1 },
  '/processos': { section: 'Gestão', icon: 'briefcase', rank: 2 },
  '/mobile': { section: 'Demonstração', icon: 'phone', label: 'Hoje no celular', rank: 1 },
  '/portal': { section: 'Demonstração', icon: 'external', rank: 2 },
};
/** Administração e Privacidade são configuração: ficam no menu do perfil, não na navegação de trabalho. */
const SETTINGS_GROUPS = ['Administração', 'Privacidade'];
const SECTION_ORDER = ['Hoje', 'Conferir e aprovar', 'Clientes', 'Modelos', 'Gestão', 'Administração', 'Plataforma', 'Privacidade', 'Demonstração'];
const SETTINGS_ICON: Record<string, string> = {
  '/admin/onboarding': 'rocket', '/admin/usuarios': 'users', '/admin/especialidades': 'columns', '/admin/ia': 'sparkles', '/admin/escritorio': 'building',
  '/admin/indicadores': 'chart', '/admin/auditoria': 'history', '/privacidade': 'eye', '/privacidade/titulares': 'inbox', '/privacidade/retencao': 'clock', '/privacidade/incidentes': 'alert',
};
const iconFor = (path: string, group: string): string => SETTINGS_ICON[path] ?? SPEC[path]?.icon ?? (group === 'Plataforma' ? 'server' : 'dot');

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
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('lastro.tema', theme);
    } catch {
      /* armazenamento indisponível (modo privado): o tema vale só nesta sessão */
    }
  }, [theme]);

  const { primary, groups } = useMemo(() => {
    type Item = { route: RouteDef; label: string; icon: string; rank: number };
    const prim: Item[] = [];
    const grp = new Map<string, Item[]>();
    for (const r of ROUTES.filter((x) => x.nav && x.roles.includes(me.role) && x.path !== '/casos/novo' && !SETTINGS_GROUPS.includes(x.nav.group))) {
      const s = SPEC[r.path];
      const item: Item = { route: r, label: s?.label ?? r.nav!.label, icon: iconFor(r.path, r.nav!.group), rank: s?.rank ?? 50 + (r.nav!.order ?? 0) / 1000 };
      if (s?.primary) prim.push(item);
      else grp.set(s?.section ?? r.nav!.group, [...(grp.get(s?.section ?? r.nav!.group) ?? []), item]);
    }
    const ord = (k: string) => (SECTION_ORDER.includes(k) ? SECTION_ORDER.indexOf(k) : SECTION_ORDER.length);
    return {
      primary: prim.sort((a, b) => a.rank - b.rank),
      groups: [...grp.entries()].sort((a, b) => ord(a[0]) - ord(b[0])).map(([k, v]) => ({ name: k, items: v.sort((a, b) => a.rank - b.rank) })),
    };
  }, [me.role]);
  const settings = useMemo(
    () => ROUTES.filter((x) => x.nav && x.roles.includes(me.role) && SETTINGS_GROUPS.includes(x.nav.group)).sort((a, b) => SETTINGS_GROUPS.indexOf(a.nav!.group) - SETTINGS_GROUPS.indexOf(b.nav!.group) || (a.nav!.order ?? 0) - (b.nav!.order ?? 0)),
    [me.role],
  );
  const menus = useMemo(() => {
    const [first, ...rest] = groups;
    const out: { name: string; sections: { title: string; items: (typeof groups)[number]['items'] }[] }[] = [];
    if (first) out.push({ name: first.name, sections: [{ title: first.name, items: first.items }] });
    if (rest.length > 0) out.push({ name: 'Mais', sections: rest.map((g) => ({ title: g.name, items: g.items })) });
    return out;
  }, [groups]);
  const canNewCase = ROUTES.some((r) => r.path === '/casos/novo' && r.roles.includes(me.role));
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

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
  const [signedOut, setSignedOut] = useState(false);
  const userRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setNavOpen(false);
    setUserOpen(false);
    setOpenGroup(null);
  }, [path]);
  useEffect(() => {
    if (hit && !allowed) navigate(homeFor(me.role, ROUTES));
  }, [hit, allowed, me.role]);
  useEffect(() => {
    if (!userOpen && !openGroup) return;
    const onDown = (e: MouseEvent) => {
      if (!userRef.current?.contains(e.target as Node)) setUserOpen(false);
      if (!navRef.current?.contains(e.target as Node)) setOpenGroup(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Devolve o foco ao botão que abriu o painel (senão o foco some junto com o painel e o teclado "se perde").
      const trigger = userOpen ? userRef.current?.querySelector<HTMLElement>('.app-user__btn') : navRef.current?.querySelector<HTMLElement>('button[aria-expanded="true"]');
      trigger?.focus();
      setUserOpen(false);
      setOpenGroup(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [userOpen, openGroup]);

  const enter = (id: string) => {
    switchUser(id);
    setSignedOut(false);
    navigate(homeFor(state.members.find((m) => m.id === id)?.role ?? 'adv', ROUTES));
  };
  const settingsMode = settings.some((r) => path === r.path || path.startsWith(`${r.path}/`));
  const isActive = (p: string) => path === p || path.startsWith(`${p}/`);

  if (signedOut) {
    return (
      <main className="app-signedout" id="conteudo">
        <div className="app-card app-signedout__card">
          <span className="app-brand__mark" aria-hidden="true">
            L
          </span>
          <h1 className="app-h1">Você saiu do Lastro</h1>
          <p className="app-sub">Demonstração com dados sintéticos: não há senha. Escolha com qual perfil entrar.</p>
          <ul className="app-signedout__list">
            {state.members
              .filter((m) => m.active)
              .map((m) => (
                <li key={m.id}>
                  <button type="button" className="app-user__btn app-signedout__btn" onClick={() => enter(m.id)}>
                    <span className="app-avatar" aria-hidden="true">
                      {initials(m.name)}
                    </span>
                    <span className="app-user__who">
                      <strong>{m.name}</strong>
                      <span>{ROLE_LABEL[m.role]}</span>
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        </div>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <a className="app-skip" href="#conteudo">
        Ir para o conteúdo
      </a>
      <header className="app-top">
          <Link to={homeFor(me.role, ROUTES)} className="app-brand" aria-label="Lastro, ir para o início">
            <span className="app-brand__mark" aria-hidden="true">
              L
            </span>
            <span className="app-brand__text">
              <strong>Lastro</strong>
            </span>
          </Link>
          {settingsMode ? (
            <p className="app-top__title">Configurações</p>
          ) : (
            <nav id="app-nav" className={navOpen ? 'app-topnav app-topnav--open' : 'app-topnav'} aria-label="Navegação principal" ref={navRef}>
              <ul className="app-topnav__list">
                {primary.map((it) => (
                  <li key={it.route.path}>
                    <Link to={it.route.path} aria-current={isActive(it.route.path) ? 'page' : undefined} className="app-pill">
                      {it.label}
                    </Link>
                  </li>
                ))}
                {menus.map((m) => {
                  const hasActive = m.sections.some((s) => s.items.some((it) => isActive(it.route.path)));
                  const open = openGroup === m.name;
                  return (
                    <li key={m.name} className="app-drop">
                      <button type="button" className="app-pill" data-active={hasActive || undefined} aria-expanded={open} aria-haspopup="true" onClick={() => setOpenGroup(open ? null : m.name)}>
                        {m.name}
                        <Icon name="chevron" size={14} />
                      </button>
                      {open && (
                        <div className="app-drop__panel">
                          {m.sections.map((s) => (
                            <section key={s.title}>
                              {m.sections.length > 1 && <p className="app-drop__title">{s.title}</p>}
                              <ul>
                                {s.items.map((it) => (
                                  <li key={it.route.path}>
                                    <Link to={it.route.path} aria-current={isActive(it.route.path) ? 'page' : undefined} className="app-menuitem">
                                      <Icon name={it.icon} />
                                      <span>{it.label}</span>
                                    </Link>
                                  </li>
                                ))}
                              </ul>
                            </section>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </nav>
          )}
          <div className="app-top__right">
            {canNewCase && !settingsMode && (
              <Link to="/casos/novo" className="app-newcase" aria-label="Novo caso" aria-current={path === '/casos/novo' ? 'page' : undefined}>
                <Icon name="plus" size={16} />
                <span>Novo caso</span>
              </Link>
            )}
            <p className="app-demo" role="note">
              <span className="app-demo__dot" aria-hidden="true" />
              Dados sintéticos
            </p>
            {!settingsMode && (
              <button type="button" className="app-menubtn" aria-expanded={navOpen} aria-controls="app-nav" onClick={() => setNavOpen((v) => !v)}>
                {navOpen ? 'Fechar' : 'Menu'}
              </button>
            )}
            <div className="app-user" ref={userRef}>
              <button type="button" className="app-user__btn" aria-label={`Perfil e configurações: ${me.name}, ${ROLE_LABEL[me.role]}`} aria-expanded={userOpen} aria-controls="app-user-panel" onClick={() => setUserOpen((v) => !v)}>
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
                  <div className="app-user__head">
                    <span className="app-avatar app-avatar--lg" aria-hidden="true">
                      {initials(me.name)}
                    </span>
                    <div>
                      <strong>{me.name}</strong>
                      <p className="app-sub">{ROLE_LABEL[me.role]}</p>
                    </div>
                  </div>
                  {settings.length > 0 && (
                    <div className="app-user__sec">
                      <Link to={settings[0]!.path} className="app-menuitem" aria-current={settingsMode ? 'page' : undefined}>
                        <Icon name="list" />
                        <span>Configurações</span>
                      </Link>
                    </div>
                  )}
                  <div className="app-user__sec">
                    <label className="app-field">
                      <span className="app-label">Tema</span>
                      <select className="app-select" value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
                        {(Object.keys(THEME_LABEL) as Theme[]).map((k) => (
                          <option key={k} value={k}>
                            {THEME_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <details className="app-user__demo">
                    <summary>Ferramentas da demonstração</summary>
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
                  </details>
                  <button
                    type="button"
                    className="app-menuitem app-menuitem--out"
                    onClick={() => {
                      setUserOpen(false);
                      setSignedOut(true);
                    }}
                  >
                    <Icon name="external" />
                    <span>Sair</span>
                  </button>
                </div>
              )}
            </div>
          </div>
      </header>
      <div className="app-body">
        {settingsMode && (
          <aside className="app-side" aria-label="Configurações">
            <Link to={homeFor(me.role, ROUTES)} className="app-back">
              <Icon name="back" />
              <span>Voltar ao trabalho</span>
            </Link>
            <nav aria-label="Configurações">
              {SETTINGS_GROUPS.map((g) => {
                const items = settings.filter((r) => r.nav!.group === g);
                if (items.length === 0) return null;
                return (
                  <div key={g} className="app-navgroup app-navgroup--flat">
                    <p className="app-navgroup__title">{g === 'Administração' ? 'Escritório' : g}</p>
                    <ul>
                      {items.map((r) => (
                        <li key={r.path}>
                          <Link to={r.path} aria-current={path === r.path || (r.path !== '/privacidade' && path.startsWith(`${r.path}/`)) ? 'page' : undefined} className="app-navlink">
                            <Icon name={iconFor(r.path, r.nav!.group)} />
                            <span>{r.nav!.label}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </nav>
          </aside>
        )}
        <div className="app-main">
          <main id="conteudo" className={settingsMode ? 'app-content app-content--settings' : 'app-content'} tabIndex={-1}>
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
    </div>
  );
}
