# NZ golf course data audit

OpenStreetMap data as of 2026-12-28T06:38:59Z. LiDAR measured from the LINZ 1 m DEM and DSM (16 m overview pixels inside each course boundary). Full table: `nz-courses.csv`.

## Headline

409 courses (plus 7 excluded as mini golf, disc golf, driving ranges or closed).

| Status | Courses | Meaning |
|---|---|---|
| complete | 327 (80%) | Full set of numbered holes, every one with par and a green outline |
| playable | 43 (11%) | Full set of numbered hole lines, but some par or green outlines missing |
| needs-numbers | 11 (3%) | Nine or more hole lines drawn, but mostly without hole numbers. Quick to fix in the editor |
| partial | 11 (3%) | Some holes mapped, not a full set |
| features-only | 3 (1%) | Greens or tees drawn, but no hole lines to say which is which |
| outline-only | 9 (2%) | Just the boundary |
| point-only | 5 (1%) | Just a dot |

## Hole details

6331 holes are mapped nationally, on 6007 drawn lines. Some lines are two holes, where a nine is played twice. Of those holes:

| Detail | Holes that have it |
|---|---|
| Par | 5897 (93%) |
| Stroke index | 674 (11%) |
| Length tag | 0 (0%) |
| Green outline | 6293 (99%) |
| Tee outline | 3353 (53%) |
| Fairway | 2723 (43%) |
| At least one bunker nearby | 3009 (48%) |

Also mapped inside course boundaries: 6078 greens, 6753 tees (1575 labelled with a colour), 3076 fairways, 5838 bunkers. 904 golf features are not near any mapped course.

## LiDAR

| Coverage | Courses |
|---|---|
| Ground model covers 95% or more | 390 (95%) |
| Ground model covers part | 1 (0%) |
| No ground model | 18 (4%) |
| Surface model (tree heights) covers 95% or more | 390 (95%) |

No LiDAR: (unnamed), Allan Grange Golf Club, Chatham Islands Golf Club, Clinton Golf Course, Cromwell Golf Club, Eketahuna Golf Club, Glenorchy Golf Club, Heriot Golf Club, Lake Hawea Golf Club, Lawrence Golf Club, Maniototo Golf Club, Naseby Golf Club, Norsewood Golf Club, Over The Top Golf, Patearoa Golf Club, Taihape Golf Club, Tapanui Golf Club, Tarras Golf Club.

## By region

Region comes from the LiDAR survey, so courses without one are grouped together.

| Region | Courses | Complete or playable | Partial | Holes |
|---|---|---|---|---|
| canterbury | 68 | 64 | 0 | 1090 |
| waikato | 54 | 49 | 1 | 886 |
| auckland | 44 | 37 | 1 | 719 |
| otago | 37 | 35 | 1 | 535 |
| wellington | 28 | 27 | 0 | 441 |
| northland | 24 | 21 | 0 | 351 |
| southland | 24 | 20 | 2 | 297 |
| manawatu-whanganui | 23 | 22 | 0 | 352 |
| bay-of-plenty | 23 | 21 | 0 | 393 |
| taranaki | 19 | 17 | 1 | 319 |
| no LiDAR survey | 18 | 15 | 2 | 198 |
| hawkes-bay | 16 | 15 | 0 | 273 |
| tasman | 8 | 7 | 0 | 108 |
| marlborough | 7 | 7 | 0 | 108 |
| gisborne | 7 | 4 | 3 | 108 |
| west-coast | 6 | 6 | 0 | 99 |
| nelson | 3 | 3 | 0 | 54 |

## Complete

| Course | Holes | Greens | Par | Stroke index | Tees | Bunkers | Score |
|---|---|---|---|---|---|---|---|
| Alexandra Golf Club | 18 | 18 | 18 | 18 | 18 | 17 | 100 |
| Arikikapakapa | 18 | 18 | 18 | 18 | 18 | 42 | 100 |
| Arrowtown Golf Club | 18 | 18 | 18 | 18 | 18 | 1 | 100 |
| Coromandel Golf Club | 18 | 18 | 18 | 18 | 17 | 3 | 100 |
| Dunstan Golf Club | 18 | 18 | 18 | 18 | 18 | 15 | 100 |
| Fairview Estate | 18 | 18 | 18 | 18 | 18 | 15 | 100 |
| Harewood Golf Club | 18 | 18 | 18 | 18 | 18 | 13 | 100 |
| Hastings Golf Club | 18 | 18 | 18 | 18 | 18 | 34 | 100 |
| Hawke's Bay Golf Club | 18 | 18 | 18 | 18 | 18 | 21 | 100 |
| Manawatu Golf Club | 18 | 18 | 18 | 18 | 18 | 51 | 100 |
| Maraenui Golf Club | 18 | 18 | 18 | 18 | 18 | 29 | 100 |
| Marlborough Golf Club | 18 | 18 | 18 | 18 | 18 | 8 | 100 |
| Mercury Bay Golf Club | 18 | 18 | 18 | 18 | 18 | 3 | 100 |
| Miramar Golf Club (The Members' Course) | 9 | 9 | 9 | 9 | 9 | 33 | 100 |
| Mount Maunganui Golf Club | 18 | 18 | 18 | 18 | 18 | 44 | 100 |
| New Judgeford Golf Club | 18 | 18 | 18 | 18 | 18 | 9 | 100 |
| Ōmokoroa Golf Club | 18 | 18 | 18 | 18 | 18 | 11 | 100 |
| Palmerston North Golf Club | 18 | 18 | 18 | 18 | 18 | 19 | 100 |
| Puketitiri Golf Club | 18 | 18 | 18 | 18 | 18 | 2 | 100 |
| Queenstown Golf Club | 18 | 18 | 18 | 18 | 18 | 24 | 100 |
| Royal Wellington Golf Club (Heretaunga Course) | 18 | 18 | 18 | 18 | 18 | 43 | 100 |
| Royal Wellington Golf Club (Terrace Course) | 9 | 9 | 9 | 9 | 9 | 12 | 100 |
| Russley Golf Club | 18 | 18 | 18 | 18 | 18 | 51 | 100 |
| Taupo Golf Club (Centennial Course) | 18 | 18 | 18 | 18 | 18 | 46 | 100 |
| Taupo Golf Club (Tauhara Course) | 18 | 18 | 18 | 18 | 18 | 10 | 100 |
| Tauranga Golf Club | 18 | 18 | 18 | 18 | 18 | 23 | 100 |
| Te Puke Golf Club | 18 | 18 | 18 | 18 | 18 | 30 | 100 |
| Waiheke Golf Club | 18 | 18 | 18 | 16 | 18 | 2 | 100 |
| Wainui Golf Club | 18 | 18 | 18 | 18 | 18 | 42 | 100 |
| Waipukurau Golf Club | 18 | 18 | 18 | 18 | 18 | 3 | 100 |
| Wairakei International Golf Course | 18 | 18 | 18 | 18 | 18 | 109 | 100 |
| Wanaka Golf Club | 18 | 18 | 18 | 18 | 18 | 12 | 100 |
| Frankton Golf Centre | 9 | 9 | 9 | 9 | 8 | 0 | 99 |
| Paraparaumu Beach Golf Club | 18 | 18 | 18 | 17 | 16 | 36 | 99 |
| RNZAF Golf Club | 18 | 18 | 18 | 17 | 16 | 5 | 99 |
| Te Ārai Links | 18 | 36 | 36 | 12 | 36 | 124 | 99 |
| Otumoetai Golf Course | 18 | 18 | 18 | 4 | 18 | 6 | 97 |
| Takapau Golf Club | 18 | 18 | 18 | 6 | 18 | 5 | 97 |
| Akarana Golf Course | 18 | 18 | 18 | 0 | 18 | 37 | 96 |
| Ashburton Golf Club | 18 | 18 | 18 | 0 | 17 | 35 | 96 |
| Avondale Golf Club | 18 | 18 | 18 | 0 | 17 | 22 | 96 |
| Berhampore Municipal Golf Course | 18 | 18 | 18 | 0 | 17 | 0 | 96 |
| Bottle Lake Golf Club | 18 | 18 | 18 | 0 | 18 | 12 | 96 |
| Boulcott's Farm Heritage Golf Club | 18 | 24 | 24 | 0 | 24 | 49 | 96 |
| Cambridge Golf Club | 18 | 18 | 18 | 0 | 18 | 30 | 96 |
| Cape Kidnappers Golf Course | 18 | 18 | 18 | 0 | 18 | 108 | 96 |
| Carrington Estate | 18 | 18 | 18 | 0 | 18 | 65 | 96 |
| Castlecliff Golf Course | 18 | 18 | 18 | 0 | 18 | 35 | 96 |
| Chisholm Park Golf | 18 | 18 | 18 | 0 | 18 | 24 | 96 |
| Christchurch Golf Club | 18 | 18 | 18 | 0 | 18 | 72 | 96 |
| Clarks Beach Golf Course | 18 | 18 | 18 | 0 | 17 | 32 | 96 |
| Clearwater Golf Club | 18 | 18 | 18 | 0 | 18 | 66 | 96 |
| Eltham Golf Club | 18 | 18 | 18 | 0 | 18 | 5 | 96 |
| Everglades Country Golf Club | 9 | 9 | 9 | 0 | 9 | 11 | 96 |
| Ferrymead Golf Course | 18 | 18 | 18 | 0 | 18 | 4 | 96 |
| Fitzroy Golf Club | 18 | 18 | 18 | 0 | 18 | 5 | 96 |
| Gibbston Valley Golf Club | 18 | 18 | 18 | 0 | 18 | 0 | 96 |
| Gleniti Golf Course | 18 | 18 | 18 | 0 | 17 | 12 | 96 |
| Green Acres Country Club | 18 | 18 | 18 | 0 | 18 | 13 | 96 |
| Hamilton Golf Club | 18 | 18 | 18 | 0 | 18 | 25 | 96 |
| Hanmer Springs Golf Club | 18 | 18 | 18 | 0 | 17 | 1 | 96 |
| Hauraki Golf Club | 18 | 18 | 18 | 0 | 18 | 18 | 96 |
| Hawera Golf Club | 18 | 18 | 18 | 0 | 18 | 9 | 96 |
| Helensville Golf Club | 18 | 18 | 18 | 0 | 18 | 19 | 96 |
| Hukanui Golf Club | 18 | 18 | 18 | 0 | 17 | 14 | 96 |
| Jacks Point Golf Course | 18 | 18 | 18 | 0 | 18 | 88 | 96 |
| Kaiapoi Golf Club | 18 | 18 | 18 | 0 | 17 | 25 | 96 |
| Karori Golf Club | 18 | 18 | 18 | 0 | 18 | 5 | 96 |
| Kauri Cliffs | 18 | 18 | 18 | 0 | 18 | 71 | 96 |
| Kerikeri Golf Club | 18 | 18 | 18 | 0 | 18 | 36 | 96 |
| Kinloch Village Golf Club | 18 | 18 | 18 | 0 | 17 | 8 | 96 |
| Lakes Resort | 18 | 18 | 18 | 0 | 18 | 22 | 96 |
| Levin Golf Club | 18 | 19 | 19 | 0 | 18 | 25 | 96 |
| Manor Park Golf Sanctuary | 18 | 18 | 18 | 0 | 18 | 30 | 96 |
| Martinborough Golf Course | 18 | 18 | 18 | 0 | 18 | 9 | 96 |
| Masterton Golf Club | 18 | 18 | 18 | 0 | 18 | 16 | 96 |
| Matamata Golf Club | 18 | 18 | 18 | 0 | 17 | 29 | 96 |
| McLeans Island Golf Club | 18 | 18 | 18 | 0 | 18 | 19 | 96 |
| Millbrook - Coronet 18 Course | 18 | 18 | 18 | 0 | 18 | 63 | 96 |
| Morrinsville Golf Club | 18 | 18 | 18 | 0 | 18 | 12 | 96 |
| Motueka Golf Course | 18 | 18 | 18 | 0 | 18 | 17 | 96 |
| Muriwai Golf Club | 18 | 18 | 18 | 0 | 18 | 65 | 96 |
| Nelson Golf Club | 18 | 18 | 18 | 0 | 18 | 45 | 96 |
| North Otago Golf Club | 18 | 18 | 18 | 0 | 18 | 27 | 96 |
| Ōhope Beach Golf Links | 18 | 18 | 18 | 0 | 18 | 17 | 96 |
| Omanu Golf Club | 18 | 19 | 19 | 0 | 19 | 30 | 96 |
| Orlando Country Club | 18 | 18 | 18 | 0 | 18 | 0 | 96 |
| Otago Golf Club | 19 | 19 | 19 | 0 | 19 | 60 | 96 |
| Ōtaki Golf Club | 18 | 18 | 18 | 0 | 18 | 18 | 96 |
| Pakuranga Golf Club | 18 | 21 | 21 | 0 | 20 | 37 | 96 |
| Picton Golf Club | 18 | 18 | 18 | 0 | 18 | 0 | 96 |
| Pines Golf Club | 18 | 18 | 18 | 0 | 17 | 10 | 96 |
| Pleasant Point Golf Club | 18 | 18 | 18 | 0 | 18 | 1 | 96 |
| Pō​​​​​​​rangahau Country Club | 18 | 18 | 18 | 0 | 18 | 1 | 96 |
| Poverty Bay Golf Club | 18 | 18 | 18 | 0 | 17 | 36 | 96 |
| Pupuke Golf Course | 18 | 19 | 19 | 0 | 17 | 33 | 96 |
| Rangiora Golf Club | 18 | 18 | 18 | 0 | 17 | 11 | 96 |
| Redwood Park Golf Club | 18 | 18 | 18 | 0 | 17 | 16 | 96 |
| Remuera Golf Club | 18 | 18 | 18 | 0 | 18 | 39 | 96 |
| Renner Park Golf Course | 18 | 18 | 18 | 0 | 18 | 4 | 96 |
| Rydges Formosa Golf Resort | 18 | 18 | 18 | 0 | 18 | 71 | 96 |
| Shandon Golf Club | 18 | 18 | 18 | 0 | 18 | 29 | 96 |
| Sherwood Park Golf Club | 18 | 18 | 18 | 0 | 18 | 26 | 96 |
| South Head Golf Club | 18 | 18 | 18 | 0 | 17 | 11 | 96 |
| Springfield Golf Course | 18 | 18 | 18 | 0 | 18 | 16 | 96 |
| St Clair Golf Club | 18 | 18 | 18 | 0 | 18 | 43 | 96 |
| Summerhill Estate Golf Course | 18 | 18 | 18 | 0 | 18 | 5 | 96 |
| Templeton Golf Club | 18 | 18 | 18 | 0 | 18 | 31 | 96 |
| The Dunes Matarangi Golf Club | 18 | 18 | 18 | 0 | 18 | 46 | 96 |
| The Kinloch Club | 18 | 18 | 18 | 0 | 18 | 148 | 96 |
| The Morgans Golf Club | 9 | 9 | 9 | 0 | 9 | 0 | 96 |
| Timaru Golf Club | 18 | 18 | 18 | 0 | 18 | 35 | 96 |
| Titahi Bay Golf Club | 9 | 9 | 9 | 0 | 9 | 0 | 96 |
| Titirangi Golf Course | 18 | 18 | 18 | 0 | 18 | 71 | 96 |
| Waahi Taakaro Golf Club | 18 | 18 | 18 | 0 | 18 | 2 | 96 |
| Waimairi Beach Golf Club | 18 | 18 | 18 | 0 | 18 | 38 | 96 |
| Waimakariri Gorge Golf Club | 18 | 18 | 18 | 0 | 18 | 3 | 96 |
| Wainuiomata Golf Club | 18 | 18 | 18 | 0 | 18 | 32 | 96 |
| Waipu Golf Club | 18 | 18 | 18 | 0 | 18 | 24 | 96 |
| Wairau Valley Golf Club | 18 | 18 | 18 | 0 | 18 | 2 | 96 |
| Waitangi Golf Club | 18 | 18 | 18 | 0 | 18 | 25 | 96 |
| Waitikiri Golf Club | 18 | 18 | 18 | 0 | 17 | 35 | 96 |
| Waiuku Golf Course | 18 | 18 | 18 | 0 | 18 | 20 | 96 |
| Wanganui Golf Club | 18 | 18 | 18 | 0 | 18 | 47 | 96 |
| Weedons Country Club | 18 | 18 | 18 | 0 | 18 | 13 | 96 |
| Wellsford Golf Club | 18 | 18 | 18 | 0 | 17 | 0 | 96 |
| Whakatāne Golf Club | 18 | 18 | 18 | 0 | 18 | 40 | 96 |
| Whangamata Golf Club (Titoki Course) | 18 | 18 | 18 | 0 | 18 | 7 | 96 |
| Whitford Park Golf Club | 18 | 18 | 18 | 0 | 18 | 31 | 96 |
| Akaroa Golf Club | 18 | 18 | 18 | 0 | 16 | 1 | 95 |
| Blenheim Golf Club | 18 | 18 | 18 | 0 | 16 | 3 | 95 |
| Chamberlain Park Golf Course | 18 | 18 | 18 | 0 | 16 | 21 | 95 |
| Dannevirke Golf Club | 18 | 18 | 18 | 0 | 16 | 17 | 95 |
| Feilding Golf Club | 18 | 18 | 18 | 0 | 15 | 14 | 95 |
| Kapiti Golf Club | 18 | 18 | 18 | 0 | 15 | 0 | 95 |
| Koura Bay Golf Resort | 9 | 9 | 9 | 0 | 8 | 0 | 95 |
| Manaia Golf Club | 18 | 18 | 18 | 0 | 16 | 12 | 95 |
| Methven Golf Course | 18 | 18 | 18 | 0 | 16 | 24 | 95 |
| Ohariu Valley Golf Course | 18 | 18 | 18 | 0 | 16 | 0 | 95 |
| Ōpōtiki Golf Club | 18 | 18 | 18 | 0 | 15 | 13 | 95 |
| Paparoa Golf Course | 18 | 18 | 18 | 0 | 16 | 0 | 95 |
| Takaka Golf Club | 18 | 18 | 18 | 0 | 15 | 3 | 95 |
| Te Kowhai Golf Club | 9 | 9 | 9 | 0 | 8 | 6 | 95 |
| Waimate Golf Club | 18 | 18 | 18 | 0 | 16 | 7 | 95 |
| Waitakere Golf | 18 | 18 | 18 | 0 | 16 | 4 | 95 |
| Karamu Golf Club | 18 | 18 | 18 | 0 | 13 | 1 | 94 |
| Maramarua Golf Club | 18 | 18 | 18 | 0 | 13 | 10 | 94 |
| Rarangi Golf Club | 18 | 18 | 18 | 0 | 14 | 14 | 94 |
| Rawhiti Golf Club | 18 | 18 | 18 | 0 | 14 | 8 | 94 |
| Urenui Golf Club | 18 | 18 | 18 | 0 | 13 | 4 | 94 |
| Waitara Golf Club | 18 | 18 | 18 | 0 | 14 | 2 | 94 |
| Waverley Golf Club | 18 | 18 | 18 | 0 | 13 | 0 | 94 |
| Windross Farm Golf Course | 18 | 18 | 18 | 0 | 14 | 35 | 94 |
| Coringa Country Club | 18 | 18 | 18 | 0 | 11 | 36 | 93 |
| Hinehopu Golf Club | 18 | 18 | 18 | 0 | 12 | 5 | 93 |
| Ringa Ringa Heights Golf Club | 18 | 18 | 18 | 0 | 12 | 0 | 93 |
| Amberley Golf Club | 18 | 18 | 18 | 0 | 9 | 8 | 92 |
| Awatere Golf Club | 9 | 9 | 9 | 9 | 0 | 6 | 92 |
| Cromwell Golf Club | 18 | 18 | 18 | 18 | 18 | 10 | 92 |
| Howick Golf Club | 18 | 18 | 18 | 0 | 8 | 11 | 92 |
| Kaikohe Golf Club | 18 | 18 | 18 | 0 | 9 | 4 | 92 |
| Kaituna Golf Club | 18 | 18 | 18 | 0 | 8 | 0 | 92 |
| Lincoln Golf Club | 18 | 18 | 18 | 0 | 9 | 17 | 92 |
| Northridge Country Lodge | 9 | 9 | 9 | 0 | 4 | 0 | 92 |
| Tai Tapu Golf Club | 18 | 18 | 18 | 0 | 8 | 11 | 92 |
| Tairua Golf and Country Club | 18 | 18 | 18 | 0 | 9 | 5 | 92 |
| Westown Golf Club | 18 | 18 | 18 | 0 | 10 | 9 | 92 |
| Foxton Golf Club | 18 | 18 | 18 | 0 | 7 | 4 | 91 |
| Mahunga Golf Course | 18 | 18 | 18 | 0 | 7 | 5 | 91 |
| Māhia Golf Club | 18 | 18 | 18 | 0 | 5 | 0 | 90 |
| Chateris Bay Golf Club | 18 | 18 | 18 | 0 | 2 | 1 | 89 |
| Cheviot Golf Club | 18 | 18 | 18 | 0 | 2 | 7 | 89 |
| Mataura Golf Course | 9 | 9 | 9 | 0 | 1 | 3 | 89 |
| Nopera Golf Club | 9 | 9 | 9 | 0 | 1 | 0 | 89 |
| The Cairns Golf Course | 9 | 9 | 9 | 0 | 1 | 0 | 89 |
| Tolaga Bay Golf Club | 18 | 18 | 18 | 0 | 2 | 10 | 89 |
| 12 Oaks Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Amuri Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Ardleigh Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Awatoto Golf Public Course | 9 | 9 | 9 | 0 | 0 | 1 | 88 |
| Awhitu Golf Club | 18 | 18 | 18 | 0 | 1 | 4 | 88 |
| Balclutha Golf Club | 18 | 18 | 18 | 0 | 0 | 8 | 88 |
| Belleknowes Golf Course | 9 | 9 | 9 | 0 | 0 | 4 | 88 |
| Ben Ohau Golf Course | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Bluff Golf Club | 9 | 9 | 9 | 1 | 0 | 0 | 88 |
| Burnham Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Cape Turnagain Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Castlepoint Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Culverden Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Dipton Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Drummond Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Ellesmere Golf Club | 18 | 18 | 18 | 0 | 0 | 10 | 88 |
| Fairlie Golf Club | 18 | 18 | 18 | 0 | 0 | 7 | 88 |
| Geraldine Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Gisborne Park Golf Club | 18 | 18 | 18 | 0 | 0 | 25 | 88 |
| Gladfield Country Club | 18 | 18 | 18 | 0 | 0 | 2 | 88 |
| Golden Downs Golf Course | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Gore Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Grande Vue Golf Course | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Great Barrier Island Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Greenacres Golf Club | 18 | 18 | 18 | 0 | 0 | 27 | 88 |
| Greendale Golf Club | 18 | 18 | 18 | 0 | 0 | 2 | 88 |
| Greymouth Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Hamurana Golf Course | 9 | 9 | 9 | 0 | 0 | 3 | 88 |
| Hawarden Golf Club | 18 | 18 | 18 | 0 | 0 | 3 | 88 |
| Hawkestone Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Hikurangi Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Hokitika Golf Club | 18 | 18 | 18 | 0 | 0 | 19 | 88 |
| Hororata Golf Course | 18 | 18 | 18 | 0 | 0 | 3 | 88 |
| Houhora Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Huntly Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Inglewood Golf Club | 18 | 18 | 18 | 0 | 0 | 4 | 88 |
| Invercargill Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Island Park Golf Club | 18 | 18 | 18 | 0 | 0 | 8 | 88 |
| JTee's Golf Course & Function Centre | 9 | 9 | 9 | 0 | 0 | 2 | 88 |
| Kaikoura Golf Club | 18 | 18 | 18 | 0 | 0 | 5 | 88 |
| Kaitaia Golf Club | 18 | 18 | 18 | 0 | 0 | 29 | 88 |
| Kaitake Golf Club | 18 | 18 | 18 | 0 | 1 | 4 | 88 |
| Kaitangata Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Kamo 9 Hole | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Karamea Golf Club | 18 | 18 | 18 | 0 | 0 | 4 | 88 |
| Kawerau Golf Course | 18 | 18 | 18 | 0 | 0 | 7 | 88 |
| Kingston Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Kurow Golf Club | 18 | 18 | 18 | 0 | 0 | 1 | 88 |
| Lake View Golf and Country Club | 18 | 18 | 18 | 0 | 0 | 13 | 88 |
| Linton Golf Club | 18 | 18 | 18 | 0 | 0 | 1 | 88 |
| Lower Waitaki Golf Club | 18 | 18 | 18 | 0 | 0 | 10 | 88 |
| Lumsden Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Mackenzie Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Mangakino Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Mangawhai Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Manukorihi Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Marton Golf Club | 18 | 18 | 18 | 0 | 0 | 13 | 88 |
| Maungati Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Mayfield Golf Club | 18 | 18 | 18 | 0 | 0 | 10 | 88 |
| Middlemarch Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Mossburn Golf Course | 18 | 18 | 18 | 0 | 0 | 4 | 88 |
| Mount Nessing Golf Club | 18 | 18 | 18 | 0 | 0 | 1 | 88 |
| Murchison Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Ngāruawahia Golf Club | 18 | 18 | 18 | 0 | 0 | 1 | 88 |
| Nightcaps Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| North Shore Golf Club | 27 | 27 | 27 | 0 | 0 | 81 | 88 |
| Okaihau Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Okoroire Golf Club | 9 | 9 | 9 | 0 | 0 | 19 | 88 |
| Omakau Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Omarama Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Onewhero Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Onga Onga Golf Club | 9 | 9 | 9 | 0 | 0 | 6 | 88 |
| Opunake Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Otakou Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Otautau Golf Course | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Otematata Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Ōwaka Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Paeroa Golf Club | 18 | 18 | 18 | 0 | 0 | 6 | 88 |
| Pahiatua Golf Club | 18 | 18 | 18 | 0 | 0 | 4 | 88 |
| Patea Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Pirongia Golf Club | 18 | 18 | 18 | 0 | 0 | 5 | 88 |
| Pongaroa Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Pungarehu Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Purangi Golf and Country Club | 9 | 9 | 9 | 0 | 0 | 2 | 88 |
| Putaruru Golf Club | 18 | 18 | 18 | 0 | 0 | 14 | 88 |
| Queens Park Golf Club | 18 | 18 | 18 | 0 | 0 | 15 | 88 |
| Raglan Golf Club | 18 | 18 | 18 | 0 | 0 | 3 | 88 |
| Rakaia Golf Club | 18 | 18 | 18 | 0 | 0 | 6 | 88 |
| Rangatira Golf Club | 18 | 18 | 18 | 0 | 1 | 0 | 88 |
| Rangitikei Golf Club | 18 | 18 | 18 | 0 | 0 | 15 | 88 |
| Rawene Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Redstone Golf Course | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Riverlands Golf | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Riversdale Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Riverton Golf Club | 9 | 9 | 9 | 0 | 0 | 4 | 88 |
| Roxburgh Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Scargill Golf Club | 18 | 18 | 18 | 0 | 0 | 1 | 88 |
| Stewart Alexander Golf Club | 18 | 18 | 18 | 0 | 0 | 13 | 88 |
| Stratford Golf Club | 18 | 18 | 18 | 0 | 1 | 8 | 88 |
| Takapuna Golf Course | 18 | 18 | 18 | 0 | 0 | 14 | 88 |
| Tapora Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Tara Iti | 18 | 18 | 18 | 0 | 0 | 351 | 88 |
| Tasman Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Taumarunui Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Tawhero Golf Club | 9 | 9 | 9 | 0 | 0 | 6 | 88 |
| Te Akau Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Te Aroha Golf Club | 18 | 18 | 18 | 0 | 0 | 5 | 88 |
| Te Awamutu Golf Club | 18 | 18 | 18 | 0 | 0 | 28 | 88 |
| Te Pōhue Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Te Puia Hot Springs Golf Club | 18 | 18 | 18 | 0 | 0 | 1 | 88 |
| Temuka Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Terrace Downs Golf Resort | 18 | 18 | 18 | 0 | 0 | 51 | 88 |
| Thames Golf Club | 18 | 18 | 18 | 0 | 0 | 2 | 88 |
| The Lakes Golf Course | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Tieke Golf Estate | 18 | 18 | 18 | 0 | 0 | 1 | 88 |
| Tirau Golf Club | 18 | 18 | 18 | 0 | 0 | 4 | 88 |
| Tokanui Golf Club | 9 | 9 | 9 | 0 | 0 | 1 | 88 |
| Tokarahi Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Toko Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Tokoroa Golf Club | 18 | 18 | 18 | 0 | 0 | 16 | 88 |
| Totaradale Golf Club | 18 | 18 | 18 | 0 | 0 | 2 | 88 |
| Tuatapere Golf Club | 9 | 9 | 9 | 0 | 0 | 2 | 88 |
| Turangi Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Waikanae Golf Club | 18 | 18 | 18 | 0 | 0 | 5 | 88 |
| Waikare Golf Club | 18 | 18 | 18 | 0 | 0 | 13 | 88 |
| Waikouaiti Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Waimarino Golf Club | 18 | 18 | 18 | 0 | 0 | 7 | 88 |
| Wairakei 9-hole Golf Course | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Waitoa Park Golf Club | 9 | 9 | 9 | 0 | 0 | 5 | 88 |
| Waitomo Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Walton Golf Club | 18 | 18 | 18 | 0 | 0 | 9 | 88 |
| Warkworth Golf Club | 18 | 18 | 18 | 0 | 1 | 15 | 88 |
| Westport Golf Club | 18 | 18 | 18 | 0 | 0 | 34 | 88 |
| Whangaroa Golf Club | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Whataroa Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Winton Golf Course | 18 | 18 | 18 | 0 | 0 | 0 | 88 |
| Wyndham Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 88 |
| Norsewood Golf Club | 18 | 18 | 18 | 0 | 14 | 1 | 86 |
| Eketahuna Golf Club | 18 | 18 | 18 | 0 | 7 | 1 | 83 |
| Taihape Golf Club | 18 | 18 | 18 | 5 | 0 | 1 | 81 |
| Tarras Golf Club | 18 | 18 | 18 | 0 | 2 | 0 | 81 |
| Allan Grange Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 80 |
| Clinton Golf Course | 9 | 9 | 9 | 0 | 0 | 0 | 80 |
| Glenorchy Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 80 |
| Heriot Golf Club | 9 | 9 | 9 | 0 | 0 | 2 | 80 |
| Lake Hawea Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 80 |
| Lawrence Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 80 |
| Maniototo Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 80 |
| Naseby Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 80 |
| Patearoa Golf Club | 9 | 9 | 9 | 0 | 0 | 0 | 80 |
| Tapanui Golf Club | 18 | 18 | 18 | 0 | 0 | 2 | 80 |

## Playable

| Course | Holes | Greens | Par | Stroke index | Tees | Bunkers | Score |
|---|---|---|---|---|---|---|---|
| Wattle Downs Golf Course | 18 | 19 | 20 | 20 | 21 | 13 | 100 |
| Maungakiekie Golf Club | 18 | 19 | 18 | 0 | 19 | 47 | 96 |
| Napier Golf Club | 18 | 19 | 18 | 0 | 19 | 34 | 96 |
| New Plymouth Golf Club | 18 | 19 | 18 | 0 | 19 | 36 | 96 |
| Omaha Beach Golf Club | 18 | 19 | 18 | 0 | 19 | 41 | 96 |
| Te Marua Golf Club | 18 | 18 | 19 | 0 | 19 | 8 | 96 |
| Te Ngutu Golf Club | 18 | 19 | 18 | 0 | 17 | 20 | 96 |
| Waitematā Golf Club | 18 | 19 | 18 | 0 | 17 | 36 | 96 |
| Whangaparāoa Golf Club | 18 | 19 | 18 | 0 | 19 | 21 | 96 |
| Millbrook - Remarkables 18 Course | 18 | 18 | 17 | 0 | 18 | 75 | 95 |
| Northland Golf Club | 18 | 18 | 17 | 0 | 18 | 25 | 95 |
| Tinwald Goft Club | 18 | 18 | 15 | 0 | 18 | 16 | 94 |
| Whangarei Golf Club | 18 | 18 | 16 | 0 | 18 | 24 | 94 |
| Lake Rotoiti Golf Course | 18 | 18 | 16 | 0 | 16 | 29 | 93 |
| Waiotira Golf Club | 18 | 18 | 16 | 0 | 16 | 1 | 93 |
| Taieri Lakes Golf Club | 18 | 20 | 18 | 0 | 4 | 32 | 90 |
| Horsham Downs Golf Club | 18 | 21 | 10 | 0 | 18 | 10 | 89 |
| Waihi Golf Club | 18 | 18 | 17 | 0 | 4 | 12 | 89 |
| Highfield Golf Club | 18 | 19 | 18 | 0 | 0 | 4 | 88 |
| Hutt Park Golf Club | 9 | 10 | 9 | 0 | 0 | 2 | 88 |
| Pauanui Pines Golf Course | 18 | 19 | 18 | 0 | 0 | 4 | 88 |
| Port Chalmers Golf Club | 9 | 10 | 9 | 0 | 0 | 2 | 88 |
| Trentham Camp Golf Club | 18 | 19 | 18 | 0 | 1 | 4 | 88 |
| Waipawa Golf Club | 18 | 19 | 18 | 0 | 0 | 2 | 88 |
| Apiti Golf Club | 9 | 9 | 8 | 0 | 1 | 0 | 87 |
| Reefton Golf Club | 18 | 18 | 17 | 0 | 0 | 0 | 87 |
| Te Teko Golf Club | 18 | 18 | 17 | 0 | 0 | 9 | 87 |
| Carterton Golf Course | 18 | 18 | 0 | 0 | 17 | 10 | 81 |
| Hagley Golf Club | 18 | 18 | 0 | 0 | 18 | 19 | 81 |
| Huapai Golf Course | 18 | 18 | 0 | 0 | 18 | 26 | 81 |
| Miramar Golf Club (The Short Course) | 9 | 9 | 0 | 0 | 9 | 10 | 81 |
| Northern Wairoa Golf Club | 18 | 18 | 0 | 0 | 17 | 2 | 81 |
| Pegasus Golf and Sports Club | 18 | 18 | 0 | 0 | 18 | 62 | 81 |
| Pukekohe Golf Club | 18 | 18 | 0 | 0 | 17 | 31 | 81 |
| The Hills | 18 | 19 | 1 | 0 | 17 | 114 | 81 |
| Riversdale Beach Golf Course | 18 | 16 | 0 | 0 | 11 | 10 | 76 |
| Tahuna Golf Club | 18 | 18 | 0 | 0 | 2 | 6 | 74 |
| Lake Hood Golf Course | 9 | 9 | 0 | 0 | 0 | 0 | 73 |
| Piopio / Aria Golf Club | 18 | 18 | 0 | 0 | 0 | 0 | 73 |
| Reporoa Golf Club | 18 | 18 | 0 | 0 | 0 | 5 | 73 |
| Waikaia Golf Course | 9 | 9 | 0 | 0 | 0 | 0 | 73 |
| Waiterimu Golf Club | 9 | 9 | 0 | 0 | 0 | 3 | 73 |
| Buckley Golf Club | 18 | 2 | 0 | 0 | 0 | 0 | 55 |

## Needs numbers

| Course | Numbered | Greens | Par | Stroke index | Tees | Bunkers | Score |
|---|---|---|---|---|---|---|---|
| Wairoa Golf Club | 9 | 19 | 9 | 0 | 10 | 0 | 96 |
| Hedgehope Golf Course | 0 | 9 | 9 | 0 | 0 | 0 | 43 |
| La Pointe Golf Course | 0 | 9 | 0 | 0 | 9 | 31 | 36 |
| Murupara Golf Club | 1 | 14 | 1 | 0 | 1 | 5 | 36 |
| Ngāhinapōuri Golf Course | 0 | 9 | 0 | 0 | 9 | 14 | 36 |
| Maxwell's Golf Retreat | 0 | 9 | 0 | 0 | 4 | 14 | 32 |
| Royal Auckland Golf Course | 0 | 15 | 0 | 0 | 14 | 70 | 31 |
| Callum Brae Family Golf | 0 | 18 | 0 | 0 | 0 | 0 | 28 |
| Kawhia Golf Club | 0 | 9 | 0 | 0 | 0 | 0 | 28 |
| The Grange Golf Course | 0 | 13 | 0 | 0 | 13 | 44 | 28 |
| Waikite Valley Golf Club | 0 | 9 | 0 | 0 | 0 | 0 | 28 |

## Partial

| Course | Holes | Greens | Par | Stroke index | Tees | Bunkers | Score |
|---|---|---|---|---|---|---|---|
| Waikohu Golf Club | 17 | 17 | 17 | 0 | 17 | 0 | 91 |
| Waikaka Golf Club | 17 | 18 | 18 | 0 | 0 | 0 | 86 |
| Te Anau Golf Club | 14 | 18 | 16 | 0 | 18 | 10 | 84 |
| Whangamata Golf Club (Williamson Course) | 5 | 9 | 9 | 0 | 6 | 13 | 73 |
| Patutahi Golf Club | 14 | 14 | 14 | 0 | 0 | 3 | 70 |
| Strathmore Golf Club | 11 | 11 | 11 | 0 | 2 | 0 | 58 |
| Tahunga Golf Club | 1 | 5 | 1 | 0 | 4 | 0 | 29 |
| Te Hihi Estate Golf Course | 0 | 3 | 0 | 0 | 0 | 0 | 15 |
| Over The Top Golf | 0 | 2 | 2 | 0 | 2 | 0 | 10 |
| Barley Station Golf Course | 0 | 0 | 0 | 0 | 0 | 0 | 8 |
| (unnamed) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
