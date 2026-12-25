import { createFileRoute, Link } from "@tanstack/react-router";

import { buttonVariants } from "@/components/ui/button";
import { redirectSignedInUser } from "@/features/shell/route-guards";

export const LandingPage = (): React.ReactNode => {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6 py-16">
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
        MCP Knowledge Base
      </h1>
      <p className="max-w-2xl text-lg leading-8 text-muted-foreground">
        Turn workspace documents into cited chat answers and an authenticated
        MCP server for external AI agents.
      </p>
      <div>
        <Link to="/login" className={buttonVariants({ size: "lg" })}>
          Sign in
        </Link>
      </div>
    </main>
  );
};

export const Route = createFileRoute("/")({
  beforeLoad: async (): Promise<void> => {
    await redirectSignedInUser();
  },
  component: LandingPage,
});
