# Decisions

Newest last. Each one can be changed. Say so if you disagree.

## Phase 0

1. **Boxes instead of an NZ boundary for Overpass.** Two rectangles (mainland and Chathams) contain only NZ and sea, and are much lighter on a free server than an area filter.
2. **Overpass server order.** `overpass.private.coffee` first, then `overpass-api.de`, `maps.mail.ru`, `overpass.kumi.systems`. The first and third answered during the build. `overpass-api.de` reset every connection from the build machine, so it is untested.
3. **A course is one facility.** Outlines with the same name within 2 km are merged. Features up to 100 m outside a boundary still belong to it, because greens are often drawn over the edge.
4. **A line numbered `3;12` is two holes.** Paired values such as `handicap=17;18` are split the same way. `par=4;5` on a single-number hole is ambiguous, so it is treated as missing.
5. **Labels such as `6A` are not hole numbers.** The hole is kept, unnumbered.
6. **Hole 19 and up are spare holes** unless there are nine of them. Otago has a 19th.
7. **`natural=sand` and wetland are not hazards.** On links courses they are often dunes and damp ground. Only `golf=bunker` is a bunker.
8. **Streams count as water in play** within 35 m of a hole line. Piped ones do not.
9. **Out of bounds is never inferred** from the course boundary.
10. **LiDAR coverage is measured from pixels**, not from LINZ's published outlines, which are simplified.
11. **Datum.** NZGD2000 (LINZ maps) is treated as equal to WGS84 (GPS). New Zealand has moved by roughly a metre since 2000, so GPS sits about that far from the map. Phone GPS error is several metres, so this is ignored for now. It can become one constant shift if real rounds show it matters.
12. **Terrain format.** Ground at 1 m spacing in 2 cm steps, tree height in 25 cm steps, cut 100 m outside the boundary and gzipped. 0.2 to 0.8 MB per course.
13. **Below 90% LiDAR, use the 8 m contour model** and label it. LINZ describes that model as "not suitable for terrain analysis". Measured against LiDAR on the two test courses, tee-to-green climb was wrong by 4 to 5 m on a typical hole and up to 15 m at worst.
14. **Expected hole count** uses the tag if there is one, then the hole numbers, then a guess from area (over 32 ha means 18). The CSV says which.
15. **A hole number tagged on a tee beats distance** when linking tees to holes, as long as it is within 150 m of that hole.
16. **South Island first.** You asked for every South Island course, so all of them are built as packs. The North Island is one command away.
17. **Region boundary.** South Island means south of 40.4°S and west of 174.5°E, which splits cleanly at Cook Strait and includes Stewart Island.
18. **Terrain is reused** when a pack is rebuilt and the course boundary has not moved. `--refresh` reads it again.

## Phase 1

19. **Launch and spin follow the line between the two tour averages.** For each club, they move along the line between the LPGA and PGA columns as ball speed changes, and carry on past both ends. This reproduces the brief's plays-like table, with a largest miss of 0.4 m. Holding launch and spin fixed misses it by up to 3 m.
20. **Plays-like is read off between your two clubs that land either side of the target** in the conditions on the day. So it always agrees with the club that gets there, and never jumps from one metre to the next. With one club in the bag it is exactly the brief's method, and matches the brief's 7-iron table. An earlier version used the club you'd hit that far on a calm day. In strong wind it went badly wrong: 90 m into 40 km/h said "plays 156" while rightly picking a 121 m club. In a gale of 50 km/h or more, the number can still move by up to about 24 m over 2 m of distance.
21. **Clubs missing from the brief's table get estimated launch and spin**, worked out from loft and the clubs beside them. That covers gap, sand and lob wedges, any unusual loft, and one of the two columns for hybrids, the 7-wood and the 3-iron. They are marked as estimates in the code, and on screen under Launch monitor numbers.
22. **These are estimates too:** bounce and roll, how much soft or firm ground changes it, part swings (¾ is 0.86 of a full carry, half is 0.68), what a low or high flight does, and scatter from handicap. With no handicap entered, scatter assumes 20.
23. **Filling in a bag from two or three distances.** Each distance you enter becomes a level: how it compares with the LPGA and PGA averages for that club. Other clubs take their level from the nearest known clubs by loft. Changing a distance you've confirmed updates the estimates only, never another confirmed number.
24. **A part swing has to be more than 3 m closer than a full one to be picked.** Part swings are harder to judge.
25. **Your distances are taken as measured at 15 °C at sea level** unless you say otherwise in Settings.
26. **Wind is the same at every height** unless you turn on "Stronger wind up high". The brief's test figures use the same wind all the way up. With it on, height is measured above a straight slope from the ball to the target.
27. **Usual shape and usual miss are saved but not used until Phase 4.** "From the rough" is saved and not used yet either, because the calculator only knows a tee or the ground.
28. **Storage is ready for sync, but there is no sync.** Every bag and club has its own random id and the time it last changed, and the ids of deleted ones are kept. Settings and the last shot typed in have no time stamp.
29. **Loading a backup merges.** It adds what is missing and keeps the newer copy of anything on both sides, but a guess never replaces a distance you've confirmed, even if the guess is newer. A club deleted since the backup comes back. Units and screen colours are left as they are. On a phone with no clubs yet, the backup is taken whole, units and all.
30. **A new version waits for you to tap Update**, so nothing changes in the middle of a round. If you close the app completely instead, the phone may switch to the new version the next time you open it.
31. **GitHub Pages, with a public repository.** You chose this on 28 December 2026. GitHub only hosts sites free from public repositories. Your clubs and scores stay on your phone either way. The checks and tests have to pass before anything is published.
32. **iOS look.** You asked for this on 28 December 2026. It uses Apple's own font on iPhone and Inter elsewhere. The green answer board stays as the app's own identity, which the brief asked for. Buttons are larger than Apple's standard because of gloves, and there is a "Bright sun" theme in black, white and yellow.
33. **Side by side from 700 px wide.** This is for an iPhone Duo opened and turned sideways, tablets, and ordinary phones on their side. The screen splits into two equal halves with the gap down the middle, so nothing you tap sits on the fold. Narrower than that, including a Duo held upright, it is one column. Folding or unfolding halfway through an edit keeps what you typed. The sizes used (382 to 466 px closed, 669 and 951 px open) come from Apple's published pixel counts and people who measured the phone. The app has not been tried on a real one.
34. **A typed ball speed sets the carry**, and the other clubs are estimated from it like any confirmed distance. If you clear the ball speed later, the carry it gave stays until you type another.
35. **A long club is not offered for a high target if a shorter one does at least as well**: if the shorter one finishes at least as far, or if it lands as far and the long one clears the height by less than 2 m. Otherwise the app could pick a 3-wood that barely gets up a 20 m bank over a 4-hybrid that clears it.
36. **The ground at the target is treated as flat in this calculator**, even for a target well above or below you. Real slopes come with the course maps.
37. **iPhone quirks are allowed for.** A held plus or minus also stops on any sign of scrolling or leaving the app, because Safari doesn't always report it. The wind ring takes a tap or a sideways drag, so an up or down swipe scrolls the page. The app looks for a new version each time it comes back into view.
38. **Two contrast gaps are left as they are in Light and Dark:** the pale edges of number boxes and of the chosen button in a row. They match iOS, and the chosen one is also bold. Bright sun has solid edges for anyone who needs them.
39. **Text doesn't follow the iPhone's text size setting yet.** Pinch to zoom works. This is noted for the last phase.
40. **Aerial photos come from LINZ's open storage (`nz-imagery`), which needs no key.** Tested on 28 December 2026 on Christchurch Golf Club. LINZ Basemaps shows the same 2025 photo, and the open copy is slightly sharper because Basemaps shrinks and squashes it again. You asked for whichever is better. Your Basemaps key works too, and will fill in for any course the open storage doesn't cover. It is typed in on the phone and never goes in this repository, because LINZ gives that kind of key for individual use only.
41. **Greens get a slope map.** You asked for this on 28 December 2026. It will be a heat map with arrows pointing downhill, made from the 1 m laser survey heights. The survey is good to about 0.2 m, so it shows the general tilt and not the break of a putt, and the app will say so. Courses with only the 8 m model won't get one. It is hidden in competition mode.

## Phase 2

42. **Averaging your position doesn't make it much more exact, and the app says so.** GPS errors last: whatever puts one reading 4 m east puts the next one there too. So the accuracy shown improves by about a tenth over ten seconds and a fifth over a minute, and never goes below 3 m, whatever the phone claims. In simulated tests you were inside the circle about two times in three, which is what the circle is meant to mean. No real phone has been tested yet.
43. **A jump is ignored unless it lasts eight seconds.** If a reading puts you somewhere you couldn't have walked or driven to in the time, the dot stays where it was. A phone waking up with an old position is ignored too. After ten seconds with no readings, a new place counts straight away.
44. **Standing on a spot to mark it takes nine seconds.** The app warns you if the result could be more than 8 m out, and asks you to try again if you were walking.
45. **The app never brings up the phone's location question by itself.** It waits until you tap something that needs it. If you say no, it doesn't ask again until you tap again.
