------------------------------- MODULE Claim -------------------------------
(***************************************************************************)
(* Two sessions start the same slice.  The branch is the lock: whoever     *)
(* pushes it first owns the slice, and the push of the other must fail.    *)
(*                                                                         *)
(* The remote holds the default branch, which moves, and the slice's       *)
(* branch ref.  A starter fetches, builds a commit for the branch and      *)
(* pushes it.  Git takes a push when the ref is absent or when the new     *)
(* commit descends from the commit the ref points at (a fast-forward);     *)
(* claim-push.sh checks those facts on real git.  Two ways to build the    *)
(* commit:                                                                 *)
(*                                                                         *)
(*   "bare"   the branch points at the default branch's commit, with no    *)
(*            commit of its own (skills/plot-implement/SKILL.md, the       *)
(*            code block marked THE CLAIM)                                 *)
(*   "claim"  an empty commit with a nonce on top of it (Refs.claimBranch, *)
(*            packages/domain/src/adapters/refs/refs-remote-git.ts)        *)
(*                                                                         *)
(* A starter that looks first sees a branch that exists and resumes it     *)
(* instead of claiming it; that look is a separate step from the push.     *)
(*                                                                         *)
(* Left out: work commits on the branch, giving a branch up, more than     *)
(* one slice, the `Started:` record on the plan, and the implement lock    *)
(* of the board (one machine, one route).                                  *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Starters,
    MaxMain,        \* bound: commits the default branch gains
    ClaimRule,      \* how a starter builds its commit: "bare" (the skill) | "claim" (Refs.claimBranch) | "mixed" (one starter bare, the others claim)
    LooksFirst,     \* TRUE: a starter does not push when its fetch showed the branch (the skill's rule)
    Nonce           \* TRUE: a claim commit carries a nonce (the code).  FALSE: two claims from one base are one commit

ASSUME ClaimRule \in {"bare", "claim", "mixed"}
ASSUME LooksFirst \in BOOLEAN /\ Nonce \in BOOLEAN
ASSUME MaxMain \in Nat

VARIABLES
    main,       \* the default branch on the remote: the number of its tip commit
    ref,        \* the slice's branch on the remote: a commit, or NoRef
    pc,         \* [Starters -> "idle" | "fetched" | "owner" | "lost" | "resumed"]
    base        \* [Starters -> the default branch commit the starter fetched]

vars == <<main, ref, pc, base>>

NoRef == [kind |-> "none"]
Bare(m) == [kind |-> "bare", at |-> m]                          \* the default branch's commit m itself
ClaimOf(s, m) == [kind |-> "claim", at |-> m, by |-> IF Nonce THEN s ELSE "anyone"]
Commits == {NoRef} \cup {Bare(m) : m \in 0..MaxMain}
             \cup [kind : {"claim"}, at : 0..MaxMain, by : Starters \cup {"anyone"}]

\* new descends from old: what makes a push a fast-forward
Descends(new, old) ==
    \/ new = old
    \/ old.kind = "bare" /\ old.at <= new.at        \* a later default-branch commit, or a claim on top of one

Method(s) ==
    IF ClaimRule # "mixed" THEN ClaimRule
    ELSE IF s = (CHOOSE x \in Starters : TRUE) THEN "bare" ELSE "claim"

Built(s) == IF Method(s) = "bare" THEN Bare(base[s]) ELSE ClaimOf(s, base[s])

Init ==
    /\ main = 0 /\ ref = NoRef
    /\ pc = [s \in Starters |-> "idle"]
    /\ base = [s \in Starters |-> 0]

\* Another pull request merges into the default branch.
MainMoves == main < MaxMain /\ main' = main + 1 /\ UNCHANGED <<ref, pc, base>>

\* The starter fetches.  Where it looks first and the branch is there, it resumes that branch and claims nothing.
Fetch(s) ==
    /\ pc[s] = "idle"
    /\ base' = [base EXCEPT ![s] = main]
    /\ pc' = [pc EXCEPT ![s] = IF LooksFirst /\ ref # NoRef THEN "resumed" ELSE "fetched"]
    /\ UNCHANGED <<main, ref>>

\* The push.  Exit 0 is the whole answer the starter gets: it then believes it owns the slice.
Push(s) ==
    /\ pc[s] = "fetched"
    /\ IF ref = NoRef \/ Descends(Built(s), ref)
         THEN ref' = Built(s) /\ pc' = [pc EXCEPT ![s] = "owner"]
         ELSE UNCHANGED ref /\ pc' = [pc EXCEPT ![s] = "lost"]
    /\ UNCHANGED <<main, base>>

Next == MainMoves \/ \E s \in Starters : Fetch(s) \/ Push(s)

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* What must always hold *)

TypeOK ==
    /\ main \in 0..MaxMain /\ ref \in Commits
    /\ pc \in [Starters -> {"idle", "fetched", "owner", "lost", "resumed"}]
    /\ base \in [Starters -> 0..MaxMain]

Owners == {s \in Starters : pc[s] = "owner"}

\* At most one session believes it owns the slice.
OneOwner == Cardinality(Owners) <= 1

\* Two owners, and not even from the same commit: the second pushed a newer commit over the first one's ref.
OwnersShareACommit == \A s, t \in Owners : base[s] = base[t]

\* A slice that someone owns does not read as free.  The board derives a branch's state from its ref: a ref at
\* the default branch's tip reads `open` (branchState in packages/domain/src/rules/branch-state.ts), and an
\* eligible slice with an `open` branch is claimable (isClaimable in rules/eligible.ts).  Once the default branch
\* has moved on, a bare ref is behind it and the same function answers from the host: `merged`, `wip`, `open` or
\* `unknown`, none of which is "claimed".  The property is about the first case only.
ReadsOpen == ref = NoRef \/ (ref.kind = "bare" /\ ref.at = main)
OwnedIsNotFree == Owners # {} => ~ReadsOpen

----------------------------------------------------------------------------
(* "This never happens": each must be VIOLATED, to show the model reaches the case *)

NeverOwned   == Owners = {}
NeverLost    == \A s \in Starters : pc[s] # "lost"
NeverResumed == \A s \in Starters : pc[s] # "resumed"
NeverOldBase == \A s \in Starters : ~(pc[s] = "owner" /\ base[s] < main)
=============================================================================
