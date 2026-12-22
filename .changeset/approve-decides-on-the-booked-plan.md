---
'plot': patch
---

`plot-approve` decides the approval's arm on the plan text it writes onto. It reads the arm on the default branch before it merges a plan PR, and again on the booking's cut, and refuses `arm-moved` where either reading differs from the arm the checkout read. A clone that was not pulled no longer merges a plan PR or books a plan as Approved through the plan-PR arm after another person moved the plan to Design or a juror file made its shape disagree (#4327).

<!--
plan: docs/plans/2026-12-21-every-booking-decides-on-the-booked-plan.md
bumps:
  skills:
    plot-approve: patch
-->
