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

### Your position

42. **Averaging your position doesn't make it much more exact, and the app says so.** GPS errors last: whatever puts one reading 4 m east puts the next one there too. So the accuracy shown improves by about a tenth over ten seconds and a fifth over a minute, and never goes below 3 m, whatever the phone claims. In simulated tests you were inside the circle about two times in three, which is what the circle is meant to mean. No real phone has been tested yet.
43. **A jump is ignored unless it lasts eight seconds.** If a reading puts you somewhere you couldn't have walked or driven to in the time, the dot stays where it was. A phone waking up with an old position is ignored too. After ten seconds with no readings, a new place counts straight away.
44. **Standing on a spot to mark it takes nine seconds.** The app warns you if the result could be more than 8 m out, and asks you to try again if you were walking.
45. **The app never brings up the phone's location question by itself.** It waits until you tap something that needs it. If you say no, it doesn't ask again until you tap again.

### Downloads, backups and the LINZ key

46. **Courses download one at a time.** Each part is saved only once it is whole and checked, and cancelling a first download leaves nothing behind. Heights are fetched again only if their description or size has changed.
47. **Backups hold what you put in, never what you can download.** That is your clubs and settings, scorecards, changes to courses and favourites, but not the courses or your LINZ key. A scorecard or change deleted since comes back from an older backup, as a club does. A favourite's date changes only when you change the star, so opening a course can't undo a star in a backup.
48. **A LINZ key is checked when you save it, and again from day 80,** once each time you open the app and look at a map. When LINZ turns it down, the map stops using it. If LINZ can't be reached, the key is saved unchecked. What LINZ says to a wrong or expired key hasn't been seen, so how the app reads those answers is our best guess.

### Changes you make to a course

49. **A green you set wins over the map.** If you redraw its outline later, front and back points that no longer touch it are worked out again, and a middle left outside it is dropped.
50. **Two holes played along one line share a green.** On a nine played twice, moving the green or a bend changes both holes. Tees change on one hole only. Giving a hole another number never moves its tees or bunkers.
51. **If the map changes something you changed, yours stays until you answer.** If the thing has gone from the map, your change is kept but not used until you answer. You aren't asked about small shifts: up to 3 m for a green or an outline, 5 m for a hole line, or an outline that is less than a quarter bigger or smaller.
52. **Climbs come only from the laser survey.** The rough 8 m heights can be out by several metres, so the map shows no climb there. A tee or green you moved doesn't keep its old height. It is read again at the new spot.
53. **Loading a shared course never replaces your own work unless you say so.** You see what would change before anything is saved. Pars and stroke indexes in files from other map tools are left out, because they belong on a scorecard.

### Course list and scorecards

54. **Regions in the search come from the names LINZ gives its height surveys.** A course with no survey counts as near the regions of its five nearest neighbours. That is used for searching only and is never shown as a fact.
55. **How the score out of 100 adds up:** a tee and green on every hole 30, hole numbers 10, par 12, green outlines 12, stroke index 8, tees 8, a scorecard with lengths, rating and slope 10, bunkers 5, laser heights 5. Spare holes don't count, and a course is scored out of at least nine holes, so one drawn hole doesn't look like a finished course. Missing laser heights cost their 5 points but show as a fact, not as a job for you.
56. **On a wide screen with no course picked, the last one you opened shows.** Back goes to the screen above, not to whatever you looked at last.
57. **Stroke index is picked from 18 keys,** so a 1 is never confused with 10 to 18. Lengths are stored in metres, unrounded. Changing a card between metres and yards keeps the numbers you typed.
58. **Values the map fills in on a scorecard stay marked until you confirm them.** A stroke index is never borrowed from another set of tees. Copying a card from men to women, or back, starts with "Same par and stroke index" off. Where the tees have more than two different ones, the map says "Index by tee" and the hole's details list each.
59. **Warnings on a scorecard never stop you.** If more than three lengths are far from what the map measures, the app says so once and not hole by hole.

### Course map and green slopes

60. **Distances on the map are in a straight line.** They start from you if you have turned on "Me" and are within 100 m of the course, and from the tee otherwise. Front and back are where the line from there to the middle of the green crosses its edge, unless you placed them yourself.
61. **The map's colours differ in lightness as well as hue.** They were checked by calculation for three kinds of colour blindness, and so were the slope colours. Greens are yellow in "Bright sun". The map draws its own letters, so it never fetches fonts.
62. **The map draws no more than 2 pixels per point, to save battery.** If the phone takes the map's memory back, it starts again by itself up to three times in a minute, then stops and offers "Try again".
63. **Slopes under 1.5% show as "near flat" with a ring, not an arrow.** Tees are built flat, yet across about 600 of them the survey wobbles by about 0.6%, so a smaller slope can't be trusted. The bands are 0 to 1.5, 1.5 to 3, 3 to 5, 5 to 7, and over 7%.
64. **Heights more than 2 m outside a green are ignored,** so the bank of a bunker doesn't read as a cliff on the green's edge. With yards on, small heights on a green are in feet.
65. **A green that was under trees or on rough ground when it was surveyed gets no slopes.** Two greens like that hide the slopes for the whole course, because the survey is probably older than the course. Today that is only Gibbston Valley, surveyed in 2016.

### Course editor

66. **You place things by moving the photo under a fixed cross.** A finger hides what it points at. In scripted browser tests the cross landed about 0.3 m out on average, against 1.6 m for a tap close in and 16 m for a tap with the whole hole in view.
67. **Every change is saved at once.** Undo and redo go back up to 100 steps and last until 12 hours after your last change. Pink on the map means yours.
68. **Moving the middle of a green 15 m or more drops the front and back you set,** because they belonged to the old spot.

### Aerial photos

69. **The newest photo wins,** marked down if it is coarse or was taken in low winter sun. Mount Nessing's was chosen by eye, because long shadows cover the greens in its newest one.
70. **Brightness is evened out for each course** so greens can be read in sunlight. Colours can look slightly different from LINZ's own.
71. **Close-up detail covers what you tap precisely:** 35 m around greens and tees and 10 m around bunkers. On courses with fewer than nine holes mapped it covers everything, because you have the holes to find and draw.
72. **Photos live on their own branch, `course-photos`,** as one commit that is replaced each time. All of them together are about 260 MB, which would make the project slow to download for ever.
73. **Where the map is in the wrong place, it is reported and not moved.** Three courses sit about 3 m off their photo, and some holes of a fourth. They are listed in `reports/photo-check.md`.

### Testing

74. **Browser tests for work branches run on GitHub** (`.github/workflows/check.yml`). That never publishes. Only a push to `main` does.
