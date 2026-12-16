/**
 * Where a project stands, derived rather than stored.
 *
 * A student writes an Impact Proposal, a coach approves it or sends it back,
 * the work happens, and the project finishes with a measured result. These six
 * states are that line, and every surface — dashboard, coach queue, profile — reads them from here so they
 * cannot drift apart.
 */

export type ProposalState =
  | "drafting"
  | "with-coach"
  | "returned"
  | "approved"
  | "finished"
  | "withdrawn";

/** The fields the state is read from. Structural, so any query shape fits. */
type Proposal = {
  status: "active" | "withdrawn";
  problem: string;
  proposalSubmittedAt: Date | null;
  approvedAt: Date | null;
  returnedAt: Date | null;
  finishedAt: Date | null;
};

export function proposalState(enrolment: Proposal): ProposalState {
  if (enrolment.status === "withdrawn") return "withdrawn";
  if (enrolment.finishedAt) return "finished";
  if (enrolment.approvedAt) return "approved";
  if (enrolment.proposalSubmittedAt) return "with-coach";
  // Returned clears the submission, so this has to be checked after it.
  if (enrolment.returnedAt) return "returned";
  return "drafting";
}

export const PROPOSAL_STATES: Record<
  ProposalState,
  { label: string; next: string; dot: string; text: string }
> = {
  drafting: {
    label: "Draft",
    next: "Write the Impact Proposal",
    dot: "bg-line",
    text: "text-muted",
  },
  "with-coach": {
    label: "With coach",
    next: "Waiting on your coach to read it",
    dot: "bg-royal-purple",
    text: "text-royal-purple",
  },
  returned: {
    label: "Sent back",
    next: "Your coach asked for changes",
    dot: "bg-mustard",
    text: "text-mustard",
  },
  approved: {
    label: "Underway",
    next: "Do the work, and check in once a week",
    dot: "bg-forest-green",
    text: "text-forest-green",
  },
  finished: {
    label: "Finished",
    next: "Finished, with a result on record",
    dot: "bg-deep-blue",
    text: "text-deep-blue",
  },
  withdrawn: {
    label: "Withdrawn",
    next: "Withdrawn",
    dot: "bg-line",
    text: "text-muted",
  },
};
