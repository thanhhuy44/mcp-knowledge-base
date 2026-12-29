import { Nav } from "./nav";

export interface ShellFrameProps {
  children: React.ReactNode;
}

export const ShellFrame = ({ children }: ShellFrameProps): React.ReactNode => {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground md:flex-row">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-lg focus:bg-background focus:px-4 focus:text-sm focus:font-medium focus:text-foreground focus:ring-3 focus:ring-ring/50"
      >
        Skip to main content
      </a>
      <Nav />
      <main
        id="main-content"
        tabIndex={-1}
        className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-10"
      >
        {children}
      </main>
    </div>
  );
};
