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
