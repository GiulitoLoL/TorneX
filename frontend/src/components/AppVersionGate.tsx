import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

const updateAttemptKey = "tornex.app-update-attempt";

function rememberUpdateAttempt(
  currentVersion: string,
  publishedVersion: string,
) {
  const attempt = `${currentVersion}:${publishedVersion}`;
  try {
    const [previousAttempt, timestamp] = (
      window.sessionStorage.getItem(updateAttemptKey) ?? ""
    ).split("|");
    const now = Date.now();
    if (previousAttempt === attempt && now - Number(timestamp) < 15_000) {
      return false;
    }
    window.sessionStorage.setItem(updateAttemptKey, `${attempt}|${now}`);
  } catch {
    // La navegación sigue funcionando si el navegador bloquea el almacenamiento.
  }
  return true;
}

function reloadPage() {
  window.location.reload();
}

export default function AppVersionGate({
  children,
  version,
  onReload = reloadPage,
}: {
  children: ReactNode;
  version?: string;
  onReload?: () => void;
}) {
  const { pathname } = useLocation();
  const [checkedPath, setCheckedPath] = useState(pathname);

  useEffect(() => {
    if (!version || checkedPath === pathname) return;

    const currentVersion = version;
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 2000);

    async function checkVersion() {
      try {
        const response = await fetch("/app-version.json", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;

        const published: { version?: unknown } | null = await response.json();
        if (
          active &&
          !controller.signal.aborted &&
          typeof published?.version === "string" &&
          published.version &&
          published.version !== currentVersion &&
          rememberUpdateAttempt(currentVersion, published.version)
        ) {
          onReload();
        }
      } catch {
        // Si no se puede consultar la versión, se permite entrar a la pantalla.
      } finally {
        window.clearTimeout(timeout);
        if (active) setCheckedPath(pathname);
      }
    }

    void checkVersion();

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [checkedPath, pathname, version, onReload]);

  if (version && checkedPath !== pathname) {
    return (
      <main className="app-shell" aria-busy="true">
        <p role="status">Cargando pantalla…</p>
      </main>
    );
  }

  return children;
}
