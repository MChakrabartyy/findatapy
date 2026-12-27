import { useEffect, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router';
import { Companies, Company } from './pages/companies.tsx';
import { Compare, SharedReport } from './pages/compare.tsx';
import { Developers } from './pages/developers.tsx';
import { Home } from './pages/home.tsx';
import { Dataset, Library } from './pages/library.tsx';
import { Changelog, Method, Missing, Privacy, Scope, Terms } from './pages/reading.tsx';
import { Logo } from './ui.tsx';

function Frame({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header className="top"><div className="wrap">
      <Link to="/" className="brand"><Logo />Printshift</Link>
      <nav aria-label="Main"><NavLink to="/compare">Compare</NavLink><NavLink to="/companies">Companies</NavLink><NavLink to="/library">Library</NavLink><NavLink to="/developers">API and MCP</NavLink></nav>
    </div></header>
    <main id="main" tabIndex={-1}>{children}</main>
    <footer><div className="wrap">
      <p><Logo /> Printshift is free and open source, built by Manisha Chakraborty. It is not investment advice.</p>
      <nav aria-label="More"><Link to="/what-it-does">What it does and does not do</Link><Link to="/method">Method and accuracy</Link><Link to="/changelog">Changelog</Link><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></nav>
    </div></footer>
  </>;
}

export const App = () => (
  <Frame><Routes>
    <Route path="/" element={<Home />} />
    <Route path="/compare" element={<Compare />} />
    <Route path="/r/:id" element={<SharedReport />} />
    <Route path="/companies" element={<Companies />} />
    <Route path="/companies/:ticker/:measure" element={<Company />} />
    <Route path="/library" element={<Library />} />
    <Route path="/library/:id" element={<Dataset />} />
    <Route path="/developers" element={<Developers />} />
    <Route path="/what-it-does" element={<Scope />} />
    <Route path="/method" element={<Method />} />
    <Route path="/changelog" element={<Changelog />} />
    <Route path="/privacy" element={<Privacy />} />
    <Route path="/terms" element={<Terms />} />
    <Route path="*" element={<Missing />} />
  </Routes></Frame>
);
