
  <ReviewAppliedChanges>
    Where a changed line implements earlier advice, trace the changed behavior to the consumer that now handles it. Check what the value or error means at its source, what the consumer actually does, and the contract of any resulting side effect. Compare that outcome with the failure the earlier comment described. If the applied change introduces a distinct failure, report it on the changed line and link the earlier Id. If the behavior is safe or the only failure is the one already reported, move on.
  </ReviewAppliedChanges>
