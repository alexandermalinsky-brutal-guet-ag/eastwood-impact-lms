"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import { unwrap } from "@/lib/unwrap";

/**
 * Runs a Server Action and keeps hold of what went wrong. `done` only runs if
 * the action said yes, so a form stays open — with the words still in it —
 * when it did not.
 */
export function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  function run<T>(work: () => Promise<T>, done?: (result: Awaited<T>) => void) {
    start(async () => {
      setError("");
      try {
        const result = await unwrap(work());
        done?.(result as Awaited<T>);
      } catch (e) {
        // A redirect arrives as a throw; it has to reach the router.
        unstable_rethrow(e);
        setError(e instanceof Error ? e.message : "That did not work.");
      }
    });
  }

  /**
   * For `onSubmit`, not `action`: React empties an uncontrolled form as soon
   * as its action settles, which threw away what somebody had typed at the
   * exact moment it failed to save.
   */
  function submit<T>(work: (form: FormData) => Promise<T>, done?: (result: Awaited<T>) => void) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      run(() => work(form), done);
    };
  }

  return { pending, error, run, submit };
}
