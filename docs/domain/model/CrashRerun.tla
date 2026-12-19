---------------------------- MODULE CrashRerun -----------------------------
(***************************************************************************)
(* A command that writes in more than one step, a crash between two of     *)
(* them, and the rerun.                                                    *)
(*                                                                         *)
(* Every lifecycle command has the same shape: one write that decides      *)
(* (the booking: the commit on the default branch, or the `State:` line in *)
(* the file), and then steps that follow from it and are separate writes   *)
(* (tell the tracker, leave the receipt, move the index link).  The        *)
(* process can die between any two.  The only repair Plot has is that a    *)
(* person runs the command again, so what counts is what a run does when   *)
(* it finds the booking already made:                                      *)
(*                                                                         *)
(*   "continues"  it books nothing and still runs every later step         *)
(*   "stops"      it answers "already done" and runs nothing               *)
(*                                                                         *)
(* Left out: a step that fails without a crash, two runs at once (Booking  *)
(* has the push race), and what each later step does.                      *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    After,          \* the steps that follow the booking
    MaxCrashes,     \* bound: crashes
    RerunRule       \* "continues" | "stops"

ASSUME RerunRule \in {"continues", "stops"}
ASSUME MaxCrashes \in Nat

VARIABLES
    booked,     \* the booking is made
    done,       \* the later steps that are made
    pc,         \* "idle" | "running" | "crashed" | "finished"
    todo,       \* what the current run still has to do: SUBSET ({"book"} \cup After)
    crashes

vars == <<booked, done, pc, todo, crashes>>

Whole == booked /\ done = After

Init == booked = FALSE /\ done = {} /\ pc = "idle" /\ todo = {} /\ crashes = 0

\* A person runs the command: the first time, after a crash, or again because something is still missing.
Begin ==
    /\ pc \in {"idle", "crashed"} \/ (pc = "finished" /\ ~Whole)
    /\ IF ~booked THEN todo' = {"book"} \cup After /\ pc' = "running"
       ELSE IF RerunRule = "continues" THEN todo' = After /\ pc' = (IF After = {} THEN "finished" ELSE "running")
       ELSE todo' = {} /\ pc' = "finished"
    /\ UNCHANGED <<booked, done, crashes>>

\* The run makes its next step: the booking first, then the later steps in any order.
Step ==
    /\ pc = "running"
    /\ IF "book" \in todo
         THEN booked' = TRUE /\ todo' = todo \ {"book"} /\ UNCHANGED done
         ELSE \E s \in todo : done' = done \cup {s} /\ todo' = todo \ {s} /\ UNCHANGED booked
    /\ pc' = IF todo' = {} THEN "finished" ELSE "running"
    /\ UNCHANGED crashes

\* The process dies between two steps.
Crash ==
    /\ pc = "running" /\ crashes < MaxCrashes
    /\ pc' = "crashed" /\ todo' = {} /\ crashes' = crashes + 1
    /\ UNCHANGED <<booked, done>>

Next == Begin \/ Step \/ Crash

Spec == Init /\ [][Next]_vars
\* The person does run it again, and a run that does not crash makes its steps.
FairSpec == Spec /\ WF_vars(Begin) /\ WF_vars(Step)

----------------------------------------------------------------------------
TypeOK ==
    /\ booked \in BOOLEAN /\ done \subseteq After
    /\ pc \in {"idle", "running", "crashed", "finished"}
    /\ todo \subseteq ({"book"} \cup After) /\ crashes \in 0..MaxCrashes

\* A run that ends leaves nothing half done.
FinishedMeansWhole == pc = "finished" => Whole

\* Liveness: whatever crashed, running the command again gets every step made.
RerunMakesWhole == <>[]Whole

(* "This never happens": each must be VIOLATED *)
NeverCrashed          == crashes = 0
NeverCrashedHalfDone  == ~(pc = "crashed" /\ booked /\ done # After)
NeverWhole            == ~Whole
=============================================================================
