findMembers() gained async in this diff. Grepped findMembers(, found controller.ts:48 using the result directly with no await — it now holds a Promise. Reported, anchored to the changed signature.
