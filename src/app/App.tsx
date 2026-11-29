import { animateContent } from "./hooks/useContentTransition";
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  type ComponentType,
} from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { Navbar } from "./components/Navbar";
import { Footer } from "./components/Footer";
import {
  getRouteHeadDescriptors,
  getRouteManifest,
  getRouteMeta,
  getRouteSeoPayload,
  type RouteComponent,
} from "./config/seo";
import { EVENT_PATHS } from "./utils/eventRoutes";
import { getRoutePresentation } from "./config/routePresentation";
import {
  getLanguageFromPathname,
  isLanguageSwitch,
  useLanguage,
} from "./config/i18n";
import { LanguageProvider } from "./config/LanguageProvider";
import { PrerenderedAtContext } from "./config/PrerenderedAtContext";

export interface RouteComponentRegistry {
  routes: Record<RouteComponent, ComponentType>;
}

function applyRouteHead(pathname: string) {
  const meta = getRouteMeta(pathname);
  const seo = getRouteSeoPayload(meta);
  document.title = seo.title;
  document.documentElement.lang = meta.language;

  document
    .querySelectorAll(
      '[data-route-seo], link[rel="canonical"], link[rel="alternate"][hreflang], link[rel="preload"][as="image"], meta[name="author"], meta[name="description"], meta[name="robots"], meta[name^="twitter:"], meta[property^="og:"], script#route-json-ld',
    )
    .forEach((element) => element.remove());

  for (const descriptor of getRouteHeadDescriptors(meta)) {
    const element = document.createElement(descriptor.tag);
    element.setAttribute("data-route-seo", "");

    for (const [name, value] of Object.entries(descriptor.attributes)) {
      element.setAttribute(name, value);
    }

    if (descriptor.text) element.textContent = descriptor.text;
    document.head.append(element);
  }
}

function AppShell({
  routeComponents,
}: {
  routeComponents: RouteComponentRegistry;
}) {
  const { copy } = useLanguage();
  const { pathname, search } = useLocation();
  const routeComponent = getRouteMeta(pathname).component;
  const NotFoundComponent = routeComponents.routes.notFound;
  const mainRef = useRef<HTMLElement>(null);
  const previousRoute = useRef<{
    pathname: string;
    search: string;
    component: RouteComponent;
  } | null>(null);
  const onRouteReady = useCallback(() => {
    const last = previousRoute.current;
    previousRoute.current = { pathname, search, component: routeComponent };
    if (!last || (last.pathname === pathname && last.search === search)) return;
    const kind =
      isLanguageSwitch(last.pathname, pathname) || last.pathname === pathname
        ? "fade"
        : routeComponent === "event"
          ? "event"
          : last.component === "event" &&
              (routeComponent === "calendar" || routeComponent === "pastEvents")
            ? "back"
            : "section";
    return animateContent(
      mainRef.current?.firstElementChild as HTMLElement | null,
      kind,
    );
  }, [pathname, search, routeComponent]);
  const allowsTabletContainment =
    getRoutePresentation(routeComponent).tabletMode === "contained";
  const allowsDesktopContainment =
    getRoutePresentation(routeComponent).desktopMode === "contained";

  return (
    <div
      className={`flex min-h-svh flex-col bg-site-canvas text-site-text ${
        allowsDesktopContainment
          ? "page-fit:h-dvh page-fit:overflow-hidden page-fit:has-[[data-expanded-calendar]]:h-auto page-fit:has-[[data-expanded-calendar]]:overflow-visible"
          : ""
      } ${
        allowsTabletContainment
          ? "tablet-fit:h-dvh tablet-fit:overflow-hidden"
          : ""
      }`}
    >
      <ScrollToTop />
      <RouteMetadata />
      <a
        href="#main-content"
        className="fixed left-4 top-4 z-[60] -translate-y-20 rounded-lg bg-site-surface px-4 py-2 text-sm font-bold text-site-navy shadow-lg transition focus:translate-y-0 focus:outline-none focus:ring-2 focus:ring-site-focus"
      >
        {copy.shell.skip}
      </a>
      <Navbar />

      <main
        ref={mainRef}
        id="main-content"
        className={`${
          routeComponent === "event"
            ? "lg:flex-1"
            : routeComponent === "calendar" || routeComponent === "pastEvents"
              ? `tall-md:grid tall-md:flex-1 ${routeComponent === "calendar" ? "md:max-xl:portrait:flex-none" : ""}`
              : "tall-md:flex-1"
        } overflow-x-clip px-2.5 pt-[calc(4rem_+_10px)] land-sm:pt-[calc(3rem_+_6px)] ${
          allowsDesktopContainment
            ? "page-fit:min-h-0 page-fit:overflow-hidden page-fit:has-[[data-expanded-calendar]]:overflow-x-clip page-fit:has-[[data-expanded-calendar]]:overflow-y-visible"
            : ""
        } ${
          allowsTabletContainment
            ? "tablet-fit:min-h-0 tablet-fit:overflow-hidden"
            : ""
        }`}
      >
        <Routes>
          <Route
            path={EVENT_PATHS.en.current}
            element={
              <Navigate to={`${EVENT_PATHS.es.current}${search}`} replace />
            }
          />
          <Route
            path={EVENT_PATHS.en.archived}
            element={
              <Navigate to={`${EVENT_PATHS.es.archived}${search}`} replace />
            }
          />
          {["pagina", "page"].flatMap((segment) =>
            [
              [EVENT_PATHS.es.archived, "es"],
              [EVENT_PATHS.en.archived, "en"],
            ].map(([archivePath, language]) => (
              <Route
                key={`${language}:${segment}`}
                path={`${archivePath}${segment}/*`}
                element={
                  <Navigate
                    to={`${EVENT_PATHS.es.archived}${search}`}
                    replace
                  />
                }
              />
            )),
          )}
          {getRouteManifest({ includeEventPhotos: true }).map((route) => {
            const Component = routeComponents.routes[route.component];
            return (
              <Route
                key={route.path}
                path={route.path}
                element={
                  <Suspense
                    fallback={
                      <p className="sr-only" role="status">
                        {copy.shell.loading}
                      </p>
                    }
                  >
                    <RouteContent
                      component={Component}
                      onReady={onRouteReady}
                    />
                  </Suspense>
                }
              />
            );
          })}
          <Route
            path="*"
            element={
              <Suspense
                fallback={
                  <p className="sr-only" role="status">
                    {copy.shell.loading}
                  </p>
                }
              >
                <RouteContent
                  component={NotFoundComponent}
                  onReady={onRouteReady}
                />
              </Suspense>
            }
          />
        </Routes>
      </main>

      <Footer />
    </div>
  );
}

function RouteContent({
  component: Component,
  onReady,
}: {
  component: ComponentType;
  onReady: () => void | (() => void);
}) {
  useEffect(onReady, [onReady]);
  return <Component />;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  const previousPathname = useRef(pathname);

  useEffect(() => {
    const isInitialLoad = previousPathname.current === pathname;
    const isEquivalentLanguageRoute = isLanguageSwitch(
      previousPathname.current,
      pathname,
    );
    previousPathname.current = pathname;

    if (isInitialLoad || isEquivalentLanguageRoute || window.location.hash)
      return;

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }, [pathname]);

  return null;
}

function RouteMetadata() {
  const { pathname } = useLocation();

  useEffect(() => {
    applyRouteHead(pathname);
  }, [pathname]);

  return null;
}

export default function App({
  routeComponents,
  prerenderedAt,
}: {
  routeComponents: RouteComponentRegistry;
  prerenderedAt?: string;
}) {
  const { pathname } = useLocation();
  return (
    <PrerenderedAtContext.Provider value={prerenderedAt}>
      <LanguageProvider language={getLanguageFromPathname(pathname)}>
        <AppShell routeComponents={routeComponents} />
      </LanguageProvider>
    </PrerenderedAtContext.Provider>
  );
}
