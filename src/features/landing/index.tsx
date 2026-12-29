import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const LandingPage = (): React.ReactNode => {
  return (
    <main className="flex min-h-screen flex-col justify-center bg-background px-4 py-14 text-foreground sm:px-6 sm:py-20 lg:px-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-14 sm:gap-16">
        <header className="flex flex-col items-center gap-6 text-center">
          <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl">
            Ask your docs. See the source.
          </h1>
          <p className="max-w-xl text-pretty text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
            A knowledge base for asking questions about your documents and
            checking the passages behind the answers.
          </p>
          <Link
            to="/login"
            className={cn(
              buttonVariants({ size: "lg" }),
              "h-11 gap-2 px-5 text-base focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            )}
          >
            Sign in
            <ArrowRightIcon aria-hidden="true" className="size-4" />
          </Link>
        </header>

        <figure className="border-t border-border pt-8">
          <div className="flex flex-col gap-8">
            <div className="grid gap-2 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-6">
              <span className="text-sm font-medium text-muted-foreground">
                Question
              </span>
              <p className="text-xl leading-8 font-medium tracking-tight break-words sm:text-2xl sm:leading-9">
                How long do customers have to request a refund?
              </p>
            </div>

            <div className="grid gap-2 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-6">
              <span className="text-sm font-medium text-muted-foreground">
                Answer
              </span>
              <p className="text-lg leading-8">
                Customers can request a refund within 30 days of purchase.{" "}
                <span className="align-super text-sm font-semibold text-primary">
                  [1]
                </span>
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-6">
              <span className="text-sm font-medium text-muted-foreground">
                Source [1]
              </span>
              <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
                <blockquote className="text-lg leading-8">
                  Refund requests must be submitted within 30 days of purchase.
                  Contact support to start a request.
                </blockquote>
                <p className="mt-4 text-sm leading-6 text-muted-foreground">
                  Refund Policy — Acme Cloud Support Handbook
                </p>
              </div>
            </div>
          </div>
          <figcaption className="mt-8 text-sm text-muted-foreground">
            Example
          </figcaption>
        </figure>
      </div>
    </main>
  );
};
