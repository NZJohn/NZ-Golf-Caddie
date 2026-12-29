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
9. **Out of bounds is never inferred** from the course boundary. **Added to by 128:** the caddie steers clear of that boundary, but calls it the course edge.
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
20. **Plays-like is read off between your two clubs that land either side of the target** in the conditions on the day. So it always agrees with the club that gets there, and never jumps from one metre to the next. With one club in the bag it is exactly the brief's method, and matches the brief's 7-iron table. An earlier version used the club you'd hit that far on a calm day. In strong wind it went badly wrong: 90 m into 40 km/h said "plays 156" while rightly picking a 121 m club. In a gale of 50 km/h or more, the number can still move by up to about 24 m over 2 m of distance. **Changed by 101:** it now goes by where the ball stops, and the figures here are from before that.
21. **Clubs missing from the brief's table get estimated launch and spin**, worked out from loft and the clubs beside them. That covers gap, sand and lob wedges, any unusual loft, and one of the two columns for hybrids, the 7-wood and the 3-iron. They are marked as estimates in the code, and on screen under Launch monitor numbers.
22. **These are estimates too:** bounce and roll, how much soft or firm ground changes it, part swings (¾ is 0.86 of a full carry, half is 0.68), what a low or high flight does, and scatter from handicap. With no handicap entered, scatter assumes 20.
23. **Filling in a bag from two or three distances.** Each distance you enter becomes a level: how it compares with the LPGA and PGA averages for that club. Other clubs take their level from the nearest known clubs by loft. Changing a distance you've confirmed updates the estimates only, never another confirmed number.
24. **A part swing has to be more than 3 m closer than a full one to be picked.** Part swings are harder to judge.
25. **Your distances are taken as measured at 15 °C at sea level** unless you say otherwise in Settings.
26. **Wind is the same at every height** unless you turn on "Stronger wind up high". The brief's test figures use the same wind all the way up. With it on, height is measured above a straight slope from the ball to the target.
27. **Usual shape and usual miss are saved but not used until Phase 4.** They are used now: 123. "From the rough" is saved and not used yet either, because the calculator only knows a tee or the ground. **Changed by 106 and 115:** in a round, "From the rough" decides which clubs are offered, and your usual miss counts in practice.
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
45. **The app never brings up the phone's location question by itself.** It waits until you tap something that needs it. If you say no, it doesn't ask again until you tap again. **One exception since: 91.**

### Downloads, backups and the LINZ key

46. **Courses download one at a time.** Each part is saved only once it is whole and checked, and cancelling a first download leaves nothing behind. Heights are fetched again only if their description or size has changed.
47. **Backups hold what you put in, never what you can download.** That is your clubs and settings, scorecards, changes to courses and favourites, but not the courses or your LINZ key. A scorecard or change deleted since comes back from an older backup, as a club does. A favourite's date changes only when you change the star, so opening a course can't undo a star in a backup. **Since Phase 3 they hold your rounds too: 83.**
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

## Phase 3

### Competition rule

75. **What the Rules allow was read on the R&A's own Rule 4 page on 28 December 2026.** Distance and direction are allowed. Measuring height changes isn't, and nor is being told a club or a line from where your ball lies. Wind from a forecast is allowed, but measuring it at the course isn't. A Local Rule (G-5) can ban distance devices altogether. This settles item 7 under "Proposed changes to the brief" in `docs/PLAN.md`.
76. **Any unfinished competition round locks the whole app.** Heights, plays-like distances and club advice go from every screen and every other round until it is finished. You have to finish it before you can delete it.
77. **In a competition the only wind is the forecast's.** You can't type in your own, so nothing measured at the course gets in.
78. **Some things stay on show in a competition:** your bag's own distances, because they were made before the round, and how far each shot went. Total putts, best and worst holes and the shot map wait until the round is finished.
79. **You can carry on with a competition round after finishing it.** The card and summary then say from when to when everything was back on.

### Saving a round

80. **Every tap goes into the phone's quick storage first, and then into the database.** Closing the app right after a tap doesn't lose it. A full phone still takes it too, as long as the quick storage has room. In browser tests a shot was kept when the app was killed at once and up to 120 milliseconds after the tap. A battery going flat hasn't been tried.
81. **Two shots marked from one spot within 2.5 seconds count as one.** Otherwise a tap that bounces would add a shot.
82. **If one round is carried on with on two phones, the taps from both are kept,** in the order of their times. Load each phone's backup on the other and both end up the same.
83. **Backups hold rounds, so they are now version 3.** An older app turns one down and says to update. Older backups still load.
84. **A round keeps its own copy of the scorecards.** Changing a card later doesn't change a round you've played. The round offers you the changed card instead.

### Starting a round

85. **One round at a time.** Starting one finishes any other that isn't finished, after asking. Practice leaves real rounds alone, and nothing starts during a competition.
86. **The app opens on a real round used in the last 12 hours.** An older one waits at the top of the Play list.
87. **With no slope or rating on the card, your handicap index stands in for your strokes,** marked "about".
88. **With no scorecard typed in, par and stroke index come from the map,** labelled "From the map". The first time you play, the tees start on White, men, if the map has them.
89. **Picking a course for a round downloads it** without another tap, if there's a signal.
90. **Weather comes from Open-Meteo.** The app sends only the course's place, to two decimals, which is about a kilometre. While you set up or play a round, it gets a new forecast once the last one is over 30 minutes old, if there's a signal.

### Playing a hole

91. **Once GPS has worked in a round, it starts again after a reload without a tap.** That is an exception to 45: a phone that allowed it only once may put its question again.
92. **The app changes hole by itself only once the hole has your score.** Otherwise it asks. It moves by itself only after you stand on the next tee. When it isn't sure, Mark shot asks "Which hole is this shot on?". In simulated rounds that happened when it wasn't needed about once in 13 rounds, which is a small price for not saving shots on the wrong hole.
93. **The score opens by itself when you leave the green, and once more at the next tee.** After that there is only a note.
94. **On a hole out of reach, the target is where your longest club stops, or the corner if that comes first.** In a competition it is the flag, unless you pick another spot.
95. **A shot marked before the GPS has caught up is saved as soon as it does,** if that is within 12 seconds. After that you put the ball on the map yourself.
96. **Undo skips the app's own moves, and breaks.** Undoing a score also goes back to that hole, if nothing has happened since.
97. **Playing the provisional adds its one penalty stroke.** Marking the first ball lost puts the provisional in play.
98. **Usual times are an estimate:** 2 h 45, 3 h, 3 h 30 or 4 h for 18 holes, for one to four players. Pace is counted from the first marked shot.
99. **A note you write about a hole comes back in later rounds there.**
100. **The club shows before the map,** which takes longer to draw.

### Club advice

101. **Plays-like goes by where the ball stops, so it agrees with the club.** On the Shot tab it goes by where the ball lands if you choose "Land at target". This changes 20. The brief's plays-like table counts where the ball lands, and all of it still holds that way. By where the ball stops, one figure is further out than the brief allows: 130 m with a 7-iron, 20 m up, shows 151 and not 155, because the ball comes in flatter and runs on. The new way was compared with the version published before on 2,289 shots with a made-up bag. The Shot tab picks the same club in 97 of 100. The number moved by about 1 m on a usual shot. For a target 20 m up it moved by about 8 m, and by 26 m at most. Near the end of the bag, up a steep hill into the wind, it can still jump: from 193 to 211 between 164 and 165 m in one sample.
102. **In a side wind, the aim brings the ball back to the line.** The club allows for the distance that costs.
103. **A poor lie is a part of plays-like,** beside height, wind and air.
104. **Banks within 15 m of the ball are ignored,** because GPS can be that far out.
105. **Long grass and sand take three quarters of a ball's run.** That is an estimate. The app only knows where the long grass is on a hole with its fairway drawn on the map.
106. **Woods are out of sand, and long irons are out of heavy rough.** A greenside bunker leaves only wedges, a fairway bunker only irons and wedges, and heavy rough only hybrids and clubs with 27° of loft or more. The 27° is an estimate. "From the rough" in My bag counts as well, which changes 27.
107. **On the green, or closer than any swing in your bag, it names the shot and no club:** putt, chip or pitch, or bunker shot.

### Scoring

108. **Nine holes use half your index,** and the strokes follow stroke index order within that nine.
109. **In match play one player gets the difference in handicaps.** In skins everyone keeps their full handicap.
110. **A nine played twice with the same stroke indexes gives strokes the first time round first.**
111. **An Ambrose handicap is the team's alone.** It comes off the total as you typed it, and it can be a fraction.
112. **With no putts marked, the app guesses two.** They are saved only when you confirm the score. One mark on the very edge of the green counts as a chip, because GPS can't tell which it was.
113. **Picking up loses the hole in a match, scores no points, and leaves no full stroke total.**

### Practice rounds

114. **Where a practice ball finishes comes from the shot's own id.** A reload gives the same ball, and nothing extra is saved.
115. **Putts, and how much short shots spread, are estimates in practice.** Your usual miss pulls the ball that way, which changes 27.
116. **Practice leaves out holes that aren't on the map.** Trees don't stop a ball, and your usual shape isn't used yet. **Changed by 146:** now they do, and it is.

### Found in the review

117. **A second tap on the same spot within half a second is ignored,** and so is an Undo right after another tap. Cold thumbs and gloves tap twice. Before this, a double tap on Save marked a shot that was never hit.
118. **A club, lie or target you picked for a shot you didn't mark is dropped after 40 m,** so it can't follow you to the next shot.
119. **Players on tees with a higher par get the difference in extra strokes,** half of it over nine holes (Rules of Handicapping 6.2b). At Wānaka the men's par is 70 and the women's 72. The card says when this has been done. Stableford and Ambrose don't need it.
120. **A player taken out and added again by the same name is the same player,** so their scores come back.
121. **In a competition, the lengths of this round's own shots are hidden until it is finished,** and practice rounds can't be opened. This is a strict reading of Rule 4.3a and easy to change.

### Left for later

122. **The GPS doesn't slow down between shots yet.** The brief asks for that in section 11, to save battery. It is left for Phase 6.

## Phase 4

### Choosing the club

123. **The club is the one that takes the fewest strokes to finish the hole, on average.** The caddie tries every club on several lines, with your scatter, your usual shape and your usual miss. The likeliest few are hit about 400 times each. Where each ball finishes is turned into strokes.
124. **The strokes come from our own table of round figures by handicap.** It isn't from anyone's records. It is marked as an estimate, and you can change it under Settings, Caddie.
125. **The scatter that comes from a handicap is wider than before.** An 18 handicapper hits an ordinary green from 150 m about one time in three. That is an estimate until Phase 5 can use your own shots.
126. **Safe counts trouble at 1.75 times what it costs, and Aggressive at half.** Normal counts it as it is.
127. **When two clubs are nearly as good, the one the distance points to wins,** and then the one that loses fewer balls. Without that, the caddie would pick odd clubs for next to nothing.
128. **Past the course's drawn outline counts as trouble,** as a ball out of bounds does, but the app calls it "course edge". It says "out of bounds" only where that is mapped.
129. **If you type in the distance you like to leave, leaving it is worth 0.6 of a stroke.** Leave it empty, and closer is better. Nobody is told to lay up off a tee for next to nothing.
130. **Aiming less than 2 m off is called straight.** Nobody can aim finer than that. On long shots it is 1.2% of the distance.

### Trees

131. **Trees within 12 m of the line in the first 80 m off a tee are ignored.** The laser often sees branches over a tee, and nobody builds a tee behind a tree. A real one there would be missed.
132. **Anything under 2 m is ignored,** and so are wires and poles, which are one square wide in the survey.
133. **Where trees are on the map but there was no laser survey, the app only warns you.** It never makes up a height.
134. **The laser can't see gaps under branches.** So a low punch says "if you can see a gap".

### Slopes and the side view

135. **A slope under 3.75% where you stand counts as level.** The survey isn't good enough for less. Tees and greens count as level too, and the slope in a bunker isn't known.
136. **A slope tips the flight by 80% of its angle.** That is an estimate, and so is what it does to your scatter.
137. **The side view draws heights twice as tall when the picture would be too flat to read,** and says so.

### Around the green

138. **Within 50 m of the flag, the app gives a chip, a pitch or a bump and run in place of a full shot.** From sand beside the green it starts at 60 m. All of it is marked as an estimate.
139. **The landing spot can move up to 4 m to one side for the tilt of the green.** Putts still never get a line or a slope. 41 and 63 stand.
140. **A chip is saved without a size of swing,** so it can't pull down the distances the app will learn in Phase 5.

### On the screen

141. **There are two background workers, so the plain club never waits for the smart one.** The club nearest the distance shows first. The smart answer takes its place a moment later, or never, if something goes wrong with it.
142. **A smart answer stays up while you walk 12 m, or further if the GPS is rougher than that.** Changing the lie, the wind or anything else about the shot shows the plain club at once, until the new answer comes.
143. **When the flag is out of reach, the ring and the distances are for where the caddie would put the ball.** If you pick the spot yourself it stays there, and only the club is chosen.
144. **The plan for a hole starts with the club on the board,** and asks the caddie again from where each shot should finish. So the two never disagree. Hiding the plan lasts for that hole, and it stays in the menu. How you've played the hole before waits for Phase 5.
145. **In a real round, a shot is saved with the ring or the flag as its target,** not the line the caddie aimed along to allow for wind and slope.
146. **Practice uses the caddie's own scatter, trees, lies and slopes, and follows its aim.** This changes 116.
147. **Backups hold how you like to play it, your strokes table and the distance you like to leave.** They are still version 3, because an older app just leaves those out.
148. **None of this is worked out or shown in a competition.**

### Found in the review

149. **The lies are always on the screen.** On a small phone, long words used to push them behind the bar at the bottom. Now they stay above it, over the end of the words, until you scroll. The one exception is the smallest phone (320 px wide) just after you mark a shot, where the club and the distance come first. What comes with the smart answer goes under them, so they don't move under your thumb.
150. **The reason names warm, thin or cold air only when nothing else counts for more, or when the number would look wrong without it.** It is much the same all day, and took a line on nearly every shot. The working behind the club always has it.
151. **After the last hole, being 40 m off its green is enough for the score to open.** Before, walking back beside the hole looked like playing it, and the score often didn't open by itself.
152. **Heavy rough costs 15% of the carry, not 20%.** In published tests from the deepest rough anyone measured, shots lost 12 to 15%. You can still change it under Settings, Lies.
153. **The app only says "high confidence" when it knows enough to:** your handicap, the lie, and the hole's hazards. Otherwise medium is the most it says.
154. **Clubs that would skim along the ground off a downslope are left out,** so nobody is told to hit a 3-wood off a steep one.
155. **When two choices are nearly as good, the one more likely to find water gives way.**
156. **The plan says so when its last shot usually comes up short of the flag.**
157. **Mark shot saves the club that was on the screen when your finger went down,** even if the answer changes at that moment.
158. **Both background workers start while the course is opening.** The map waits up to 1.2 seconds for the smart club, so it doesn't slow the answer down. On a phone six times slower than the test machine, the first smart answer on a hole takes about 1.2 seconds and later ones about half a second. The plain club is there before that.
159. **A ball put on the map by hand more than 15 m from the last place gets no club, lie or target from there.** The app asks afresh.
160. **The surveyed trees left out in front of a tee are mentioned in the side view.** They still don't count in the advice, as 131 says.

## Phase 5

### Facts about your rounds

161. **Your statistics are worked out from the rounds themselves, in the background, and kept only on the phone.** They can always be made again, so no backup holds them. If you take a course off the phone, what was worked out while it was there stays.
162. **Practice rounds never count, and competition rounds count once they are finished.** An Ambrose round isn't in Your game, because its score is the team's. While a competition is being played, none of Phase 5 shows.
163. **Fairways count only where the map has one.** 103 of the 164 courses have none, so most of them give no figure. You can draw a fairway under Courses.
164. **An up and down is two strokes or fewer from within 50 m of the flag, or 60 m from sand beside the green.** A green hit is one with two putts left for par, which golfers call a green in regulation.
165. **A percentage shows only from 20 chances up.** Below that it is "7 of 14". An average for 18 holes needs nine holes with a score.
166. **"Getting better" or "Not going as well" needs ten rounds, and a change much bigger than your rounds usually differ by.** A game that hasn't changed should look changed about one time in a hundred.
167. **Best rounds and nines are kept apart for each set of tees.** The longest drive is marked "about". It counts only from a hole with every shot to the green marked and a good position at both ends.
168. **Your game is a row on the Play screen, not a sixth tab.** With more than 60 rounds, where you lose shots comes a moment after the rest.

### Distances learned from your shots

169. **Each shot is worked back to a calm day on level ground before it counts,** in the air your bag was measured in, with the same flight engine. Shots from heavy rough, sand or trees don't count towards how far a club goes, and nor do chips, shots with a penalty, and shots hit at something much nearer than the club goes.
170. **Poor strikes are weighed, not cut off at a line.** Each shot counts by how likely it is to have been a good one. The start is what is usual for your handicap, and that matters less with every shot. Only the newest 80 shots with a club are used, and the newest 80 from the range.
171. **A change to your bag is suggested only when all of these hold:** 15 good shots or more, from five different rounds or range sessions, a change of over 4 m and over 3%, a middle known to about 2 m (a little less exactly for a long club or a big change), and shots that speak strongly against the number you have. It was tried on hundreds of made-up seasons, not on a real one.
172. **Nothing in the bag changes without your yes.** A yes marks the distance as confirmed, and Undo puts the old one back. After a no it stays quiet until shots hit since then say so by themselves.
173. **The caddie mixes your own scatter with the guess from your handicap.** Your shots start to count from six good ones with a club, and count for more with each one. The guess is still marked "Estimate" until there are ten. Balls hit at the range don't count for scatter, because a mat and one ball after another flatter it.

### Where you lose shots

174. **A hole counts only when every shot to the green is marked, and the first putt.** Nothing is said before 54 such holes.
175. **It all goes by the caddie's own strokes table, so it is approximate.** You are held against the handicap in My bag unless you pick another. If the app doesn't know your handicap, it uses 20 and says that it's a guess.
176. **A part of your game is called weak only when it costs more than luck and the courses you played could explain,** and at least half a shot a round. If all your rounds are on one course, it takes more, because a hard course looks like a weak player.
177. **At most three things to practise.** Each has its reason in your own numbers. With no reason to give, it says so and sends nobody off to practise.
178. **The caddie's club is compared with yours only after 30 shots of each,** and only between shots of the same kind. It says so just as plainly when your own choice did better.

### At the range

179. **Range balls count as 5% short.** That is an estimate, and you can change it. Wind, temperature and height are optional. What you set is taken out before a distance goes near your bag.
180. **A middle distance needs five good balls. How they scatter, or a change to the bag, needs eight.** A distance you confirmed is questioned only when the balls differ from it by more than 4 m, more than 3%, and more than they could be out by themselves.
181. **Using a range distance marks it as confirmed,** moves the total by the same amount and clears a ball speed you typed in, which would have set the old carry again.
182. **If two phones have the same session, every ball on either is kept,** unless one of them took it out.
183. **There is no GPS mode for the range.** You type in or tap how far each ball went.

### Sharing and files

184. **Backups are now version 4, because they hold range sessions.** Older backups still load. A round saved as a file is version 4 too, so an older app turns it down and says to update.
185. **On the picture of a scorecard you are "Me" until you type a name.** Other players' names show unless you switch them off. The round saved for this app always has everyone's name in it, and says so.
186. **Spreadsheets are always in metres and oldest first.** They leave out practice rounds. Ambrose rounds are in them.

### Found in the review

187. **A round of nine holes is said as it was.** In the drawings its dot stands for 18 holes, so that it can sit beside the others, and tapping it says both.
188. **A distance you type in or confirm isn't argued with by shots from before it.** The club may be a new one, or the swing may have changed.
189. **A change is suggested only if it would still be worth making whichever way the day could have been out:** half the forecast's wind or half as much again, no forecast or no height survey, soft or firm ground. Those are wrong the same way for every shot on a home course, so more shots wouldn't show it.
190. **"Where you lose shots" says nothing when the holes that count went much better or worse than the rest.** Someone who never marks a chip would otherwise be judged on the holes that needed none.
