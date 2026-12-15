import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../domain/store';
import { resetAllSlices } from '../domain/slice';
import { Link, resolve, usePath, navigate, type RouteDef } from '../router';
import { ROUTES } from '../screens/routes';
import type { Role } from '../domain/types';
import { EmptyState } from '../ui/kit';

const ROLE_LABEL: Record<Role, string> = { adm: 'Administração', adv: 'Advogado', apo: 'Apoio', ops: 'Plataforma' };
type Theme = 'light' | 'dark' | 'hc';
const THEME_LABEL: Record<Theme, string> = { light: 'Claro', dark: 'Escuro', hc: 'Alto contraste' };

function homeFor(role: Role, routes: RouteDef[]): string {
  return routes.filter((r) => r.nav && r.roles.includes(role)).sort((a, b) => (a.nav?.order ?? 99) - (b.nav?.order ?? 99))[0]?.path ?? '/';
}

export function AppShell() {
  const { state, me, switchUser, reset } = useApp();
  const path = usePath();
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('lastro.tema') as Theme | null) ?? 'light');
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('lastro.tema', theme);
  }, [theme]);

  const nav = useMemo(() => {
    const groups = new Map<string, RouteDef[]>();
    for (const r of ROUTES.filter((x) => x.nav && x.roles.includes(me.role)).sort((a, b) => (a.nav?.order ?? 99) - (b.nav?.order ?? 99))) {
      const g = r.nav!.group;
      groups.set(g, [...(groups.get(g) ?? []), r]);
    }
    return [...groups.entries()];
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
  useEffect(() => setNavOpen(false), [path]);
  useEffect(() => {
    if (hit && !allowed) navigate(homeFor(me.role, ROUTES));
  }, [hit, allowed, me.role]);

  return (
    <div className="app-shell">
      <a className="app-skip" href="#conteudo">
        Ir para o conteúdo
      </a>
      <aside className="app-side" aria-label="Navegação principal">
        <div className="app-brand">
          <strong>Lastro</strong>
          <span className="app-sub">{state.tenant.name}</span>
          <button type="button" className="app-menubtn" aria-expanded={navOpen} aria-controls="app-nav" onClick={() => setNavOpen((v) => !v)}>
            {navOpen ? 'Fechar menu' : 'Menu'}
          </button>
        </div>
        <nav id="app-nav" className={navOpen ? 'app-nav--open' : undefined}>
          {nav.map(([group, items]) => (
            <div key={group} className="app-navgroup">
              <p className="app-navgroup__title">{group}</p>
              <ul>
                {items.map((r) => (
                  <li key={r.path}>
                    <Link to={r.path} aria-current={path === r.path || path.startsWith(`${r.path}/`) ? 'page' : undefined} className="app-navlink">
                      {r.nav!.label}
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
            Demonstração: dados sintéticos, sem servidor. As regras (a IA não aprova, sem página não é fato, só a última versão aprovada é exportada) valem aqui como no produto.
          </p>
          <label className="app-inline">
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
          <label className="app-inline">
            <span className="app-label">Tema</span>
            <select className="app-select" value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
              {(Object.keys(THEME_LABEL) as Theme[]).map((t) => (
                <option key={t} value={t}>
                  {THEME_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="app-linkbtn" onClick={() => { if (window.confirm('Restaurar a demonstração apaga as alterações feitas aqui. Continuar?')) { reset(); resetAllSlices(); navigate(homeFor('adv', ROUTES)); } }}>
            Restaurar demonstração
          </button>
        </header>
        <main id="conteudo" className="app-content" tabIndex={-1}>
          {!hit ? (
            <EmptyState title="Página não encontrada" hint="O endereço não existe nesta demonstração." action={<Link to={homeFor(me.role, ROUTES)}>Voltar ao início</Link>} />
          ) : !allowed ? (
            <EmptyState title="Seu perfil não acessa esta tela" hint={`Você está como ${ROLE_LABEL[me.role]}. Troque o perfil em "Entrar como" para ver outra visão.`} action={<Link to={homeFor(me.role, ROUTES)}>Ir para o início do meu perfil</Link>} />
          ) : (
            hit.route.render(hit.params)
          )}
        </main>
      </div>
    </div>
  );
}
