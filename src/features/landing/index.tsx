import { Link } from "@tanstack/react-router";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const LandingPage = (): React.ReactNode => {
  return (
    <main className="flex min-h-screen items-center bg-background px-6 py-12 text-foreground sm:px-8 lg:py-20">
      <div className="mx-auto grid w-full max-w-6xl items-center gap-10 sm:gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-16">
        <section aria-labelledby="landing-heading" className="max-w-xl">
          <h1
            id="landing-heading"
            className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl"
          >
            Ask your docs. See the source.
          </h1>
          <p className="mt-5 max-w-lg text-pretty text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
            A knowledge base for asking questions about your documents and
            checking the passages behind the answers.
          </p>
          <div className="mt-8">
            <Link
              to="/login"
              className={cn(
                buttonVariants({ size: "lg" }),
                "h-11 px-5 text-base focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              )}
            >
              Sign in
            </Link>
          </div>
        </section>

        <figure className="rounded-2xl border border-border bg-card p-5 text-card-foreground sm:p-6">
          <figcaption className="text-sm font-medium tracking-wide text-muted-foreground">
            Example
          </figcaption>
          <div className="mt-5 space-y-5">
            <div>
              <span className="block text-sm font-medium text-muted-foreground">
                Question
              </span>
              <p className="mt-1 text-base leading-7 font-medium">
                How long do customers have to request a refund?
              </p>
            </div>
            <div className="border-t border-border pt-5">
              <span className="block text-sm font-medium text-muted-foreground">
                Answer
              </span>
              <p className="mt-1 text-base leading-7">
                Customers can request a refund within 30 days of purchase.{" "}
                <span className="font-semibold text-primary">[1]</span>
              </p>
            </div>
            <div className="rounded-lg border-y border-r border-border border-l-2 border-l-primary bg-muted/40 p-4">
              <span className="block text-sm font-medium text-muted-foreground">
                Source [1]
              </span>
              <blockquote className="mt-2 text-base leading-7">
                Refund requests must be submitted within 30 days of purchase.
                Contact support to start a request.
              </blockquote>
              <p className="mt-2 text-base leading-6 text-muted-foreground">
                Refund Policy — Acme Cloud Support Handbook
              </p>
            </div>
          </div>
        </figure>
      </div>
    </main>
  );
};
