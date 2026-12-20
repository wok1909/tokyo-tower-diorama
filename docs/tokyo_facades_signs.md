# Tokyo Tower area (港区 south-central): signs and building exteriors, a field survey for a procedural generator

Survey date: 2026-12-20. Area: 芝大門, 浜松町, 大門通り, 第一京浜, 日比谷通り, 桜田通り (飯倉/麻布台), 東麻布, 三田, 麻布台, 愛宕, 虎ノ門ヒルズ edge, 芝公園.

**How reliable each number is.** Every number carries one of three tags:
- **[img]**: estimated from Street View imagery by proportion against known references: a door is about 2.1 m, a shop floor about 3.0 to 3.5 m, an office floor about 3.6 to 4.0 m, a residential floor about 2.9 m, a vending machine about 1.8 m. These are eyeball estimates with about ±25% error, not survey measurements.
- **[src]**: from a cited written source (see section 5).
- **[est]**: my own estimate or industry convention that I did not verify against a fetched source in this session.

Hex colours are all [img]. They were read from compressed Street View JPEGs under varying daylight, so treat them as palette anchors, not exact paint values.

**Coverage.** I looked at 20 distinct Street View locations (about 45 view directions) in Google Street View through the Chrome browser. Imagery dates run from Apr 2015 to Dec 2026; most are 2022 to 2026. Two user photospheres showed pre-construction 麻布台 (2019), so 麻布台ヒルズ itself is under-sampled; see the limits in section 1.3. Regulations come from Tokyo Metropolitan Government and Minato City documents.

---

## 1. Summary: rules for the generator

1. **Signs live low.** On every street type, more than 80% of visible commercial signage sits on the ground floor or the 1F/2F boundary, in a band about 2.4 to 4.5 m above the pavement [img]. Above 2F, signs appear only as (a) narrow vertical 袖看板 on a pier or building edge, (b) one-character-per-window film lettering, or (c) a corporate name on the parapet of large offices. Never place generic lettering in mid-wall on upper floors.
2. **A fascia band, not letters on the wall.** A ground-floor shop gets a continuous box band (ファサード看板) directly above the shopfront glazing. It is the width of the shop bay, 0.6 to 1.2 m tall [img], and its bottom edge is at the shopfront head (about 2.6 to 3.2 m) [img]. When a 2F balcony or slab sits above, the band sits under the slab edge, never behind or above the balcony. On corner plots the band wraps the corner.
3. **袖看板 rules.** A projecting sign is a tall, thin box about 0.45 to 0.8 m wide and 1.5 to 3.0 m tall, projecting 0.6 to 1.0 m [img]. It is fixed on the building edge pier or the pier between window bays, never across a window and never on a balcony front. Its bottom is ≥ 3.5 m above a sidewalk (≥ 2.5 m if it projects ≤ 0.5 m past the road line) and ≥ 4.5 m where there is no sidewalk [src]. Its top never exceeds the top of the wall [src]; in practice it ends 1 or more floors below the roof [img]. Projection is ≤ 1.5 m from the wall and ≤ 1 m past the road line [src]. Text is vertical, one bold colour on white or white on a dark or red ground.
4. **Sign density by street type** (share of buildings with any non-name commercial sign) [img]: B back-street restaurant lanes about 60 to 75%; A avenues about 30 to 40% (ground floor only, mostly chains, clinics and convenience stores); C residential about 5 to 10%; D new developments about 0% (name signs only).
5. **Everything below 3 m is busy; everything above is quiet.** Street clutter does most of the "Tokyo" look: のぼり旗, 置き看板 and A-boards, vending machines (1 to 3 in a row against the façade), potted plants, 電柱 with wrap ads, overhead wires, coin-parking pylons, and the green ガードパイプ (guard pipe) on 港区 sidewalks.
6. **No flat single colour.** Every building in the imagery had at least 2 materials or tones on its street face. The most common splits [img]:
   - darker or stone ground floor vs upper wall (about 60% of non-residential buildings);
   - balcony fronts in a different tone or material from the wall (about 80% of マンション);
   - end wall or stair core in a darker tile than the balcony face (about 30% of post-2000 マンション);
   - a parapet coping line in metal or a lighter tone (most buildings).
7. **Tile is the default skin.** About 50 to 60% of small and mid-size buildings are clad in porcelain tile [img]: 45二丁 mosaic (45×95 mm) [est] or 二丁掛 (60×227 mm) [src]. Generate tile as a fine running-bond texture with a joint colour lighter than the tile. Typical palettes: warm grey-beige, tan/orange-brown, dark brown or charcoal, red-brown brick, and white or pale blue-grey on clinics and offices.
8. **Colour stays muted.** 港区 and Tokyo landscape rules keep wall base colours to low chroma. Warm hues (R–Y) at chroma ≤ 4 (≤ 6 for some YR–Y ranges) cover ≥ 4/5 of each façade, and accents are capped at small shares (1/20 to 1/5 of a façade) [src]. Saturated colour belongs to signs, vending machines, のぼり and awnings, not walls.
9. **Building typology drives the façade**, not random choice:
   - office: ribbon windows with spandrel bands, or punched windows in stone;
   - マンション: balcony stack on the street or south face, with an AC unit visible on every balcony, a solid or glass parapet, and an external steel stair on the side;
   - 雑居ビル: 3 to 8 floors, 5 to 8 m frontage, one shop per floor, signs stacked on the edge pier;
   - house: 2 floors, siding or mortar, tiled or metal roof.
10. **Pencil buildings.** Frontages of 5 to 10 m with heights of 8 to 12 floors are normal on 第一京浜 and the 大門 lanes [img]. Neighbours touch with no gap, and side walls above the neighbour line are plain: painted, no windows or small ones, with pipes.
11. **Side and back walls are plain.** Any wall not facing a street: plain paint or cheap tile, small windows, 竪樋 (downpipes), AC units on brackets, refrigerant pipes, and external steel stairs. The expensive material (stone, feature tile, glass) is on the street face only.
12. **Roofs carry equipment, not billboards.** In this area big rooftop billboards are rare: none seen in 20 locations. Rooftops show 室外機 (AC condenser) clusters, a 高置水槽 or ポンプ room on older buildings, キュービクル (high-voltage switchgear cabinets), antennas, and a stair or elevator penthouse. Rooftop signs, where present, are limited to 2/3 of the building height and a top ≤ 52 m (≤ 33 m in residential zones) [src].
13. **Large developments (D):** a stone or metal podium with a planted setback of 5 to 8 m [img], a name in cut-out letters on the entrance canopy fascia or on a low horizontal granite monolith, flagpoles, no projecting signs, and a curtain wall above with vertical fins or deep mullions.
14. **Avenues next to parks (日比谷通り by 芝公園, 東京タワー surroundings):** tree canopy hides everything below about 5F [img]. Buildings are set back, with no retail signs, and 歩道橋 and blue overhead direction signs (案内標識) dominate the street view.
15. **Topography matters in 麻布台 and 愛宕.** Steep slopes have tall concrete or granite-block retaining walls (擁壁) with drain holes, and buildings step down the slope. A flat-ground generator misses this.

### 1.1 Frequent generator mistakes that real streets never show
- Letters fixed directly onto tile in the middle of an upper-floor wall. Upper-floor tenants use window film or a slot in the 袖看板 stack instead.
- A sign placed behind or across a balcony railing, or a fascia above a 2F balcony slab. Real fascias are under the slab and real 袖看板 are on piers.
- 袖看板 at random heights. Real ones are vertically aligned on a single edge pier, often stacked one per floor with uniform width.
- Signs on residential マンション upper floors. Real マンション carry only a name plate at the entrance.
- Rooftop billboards on every building. They are rare here.
- Uniform window grids on all four sides. Side and back walls are mostly blind.
- Shop signs on office towers. Towers carry a name only, near the entrance or at the parapet.
- Saturated wall colours (bright blue, green, red walls). Colour comes from signs and machines instead.
- Empty pavements. Every shop has some clutter at the 0 to 2 m level.
- Signs on the side walls of pencil buildings above the neighbour's roof. Rare, though big wall ads exist elsewhere in Tokyo; none were seen here.

### 1.2 What I could not verify
- 麻布台ヒルズ at street level: Google coverage at my drop points was either a 2019 pre-construction photosphere or the slope south of the site. Its description rests on the Toranomon Hills, Atago Green Hills and Sakurada-dori views plus general knowledge [est].
- Night lighting: Street View is daytime only, so "lit or not" is inferred from box construction (internally lit acrylic vs flat panel) [img/est].
- Rooftop contents: seen only partly from street level and from one rooftop photosphere. Rooftop frequencies are [est].
- Exact tile modules other than 二丁掛 and sizes of formwork and Pコン (form-tie cone holes) are [est], based on industry convention. I could not fetch a manufacturer table.
- 港区 numeric colour limits: the PDF tables were garbled in extraction. The Tokyo-wide table is quoted instead [src].

### 1.3 Survey limits
- 20 locations is a sample, not a census. Frequencies are rough shares over the buildings visible in those views (about 150 to 200 building faces).
- 麻布台ヒルズ itself and 三田1丁目 north edge are thin. The 三田 drop landed around 35.6510, 139.7444, which may be 三田1/2 or 東麻布 edge.

---

## 2. Part 1: Signs (看板)

### 2.1 Sign type table

Column key: **Floor/position**; **Size**; **Colour and lettering**; **Lit**; **Frequency** per street type (A avenue, B back street, C residential, D new development) as a rough share of buildings. All frequencies are [img] unless marked.

| Type (日本語) | Floor / position on building | Typical size | Colour and lettering | Lit? | A | B | C | D |
|---|---|---|---|---|---|---|---|---|
| **ファサード看板 / 欄間看板** (fascia box band above shopfront) | 1F, directly above shopfront glazing. Bottom at about 2.6 to 3.2 m; under any 2F slab or balcony edge. Spans the shop bay; wraps corners on corner plots (吉野家, 動物病院) | h 0.6 to 1.2 m, w = bay (3 to 10 m), depth 0.15 to 0.4 m [img] | Chains: brand colour ground (orange/black 吉野家, blue clinic, red 宝くじ) with white bold gothic horizontal text. Independents: white or cream ground with black or red text, 1 to 2 colours plus logo | Mostly internally lit or spot-lit (arm spotlights over fascia seen at SV4, SV11) | 30% (shop buildings only) | 60 to 70% | 5% | 0% |
| **袖看板, single** (projecting blade) | Edge pier of the façade, or pier between window bays. From 2F sill to 3F/4F. Bottom ≥ 3.5 m above sidewalk [src]; seen at about 3 to 5 m [img]. Stops ≥ 1 floor below roof [img] | w 0.45 to 0.8 m, h 1.5 to 3.0 m, projection 0.6 to 1.0 m, box depth 0.2 to 0.3 m [img] | Vertical text (縦書き), bold gothic or brush; white box with black/red text, or dark box with white text; 1 to 2 colours plus small logo; TEL number at bottom common | Usually internally lit box | 10 to 15% | 35 to 45% | <5% | 0% |
| **袖看板, multi-tenant stack** (テナント袖看板) | One continuous vertical frame on the edge pier, one slot per floor, slot aligned with its floor. Spans 2F to near top floor of a 雑居ビル | w 0.6 to 0.9 m; slot h ≈ floor height minus 0.3 to 0.5 m; total h 6 to 20 m [img/est] | Each slot a different tenant colour; vertical or horizontal text; white separators | Lit | 5% | 15 to 25% of 雑居ビル (glimpsed on 第一京浜 and 大門 lanes) | 0% | 0% |
| **壁面看板 / 切り文字** (wall sign, cut-out letters) | On wall just above the 1F window head (歯科 at SV8) or at 2 to 3.5 m beside the entrance (office tenant logo at SV12) | Letter h 0.3 to 0.8 m [img] | Single colour (purple, green, silver); channel letters or flat acrylic | Sometimes (halo or channel) | 15% | 10% | 5% (clinics) | 0% |
| **窓面カッティングシート / ウィンドウグラフィック** (window film lettering and graphics) | Upper-floor windows of shops and tenants: 2F to 4F. One large character per window (麻/雀 at SV2), or floor no. + tenant name, or full photo film (pet images at SV15) | Character h 0.6 to 0.9 m filling a window; name strips 0.2 to 0.3 m [img] | Red, white or blue letters on opaque white film; phone number line below | No (backlit by interior at night) | 10% | 20 to 30% | <5% | 0% |
| **屋上広告塔 / 屋上看板** (rooftop sign) | On roof, set back from parapet | Limited to ≤ 2/3 of building height and top ≤ 52 m (≤ 33 m in residential zones) [src] | Corporate name, horizontal | Often lit | ≈5% (one parapet-name example at SV6; no billboards seen) | ≈0% | 0% | 0% |
| **パラペット社名 / 館名切り文字 (high)** (name letters at roof level) | Top floor band or parapet of offices | Letter h 0.8 to 2 m [img/est] | Single colour, often red, blue or silver; company logo | Often lit | 10 to 15% of offices | 0% | 0% | 10% |
| **懸垂幕 / バナー** (vertical cloth banner on façade) | Hung down façade of offices, schools and hospitals | w 0.9 to 1.2 m, h 5 to 15 m [est] | Campaign text, 2 to 3 colours | No | Rare: not seen in survey [img] | 0% | 0% | 0% |
| **街路灯フラッグ** (street-lamp banner) | On lamp posts along 大門通り / shopping streets, at about 3 to 5 m | 0.45 × 1.2 m [est] | Street association design | No | – | Seen on 大門通り | – | – |
| **のぼり旗** (vertical flag on pole) | Pavement edge in front of shop, 1 to 3 per shop | 0.45–0.6 × 1.5–1.8 m cloth, pole 2.5 m [img] | Saturated red, yellow or green; vertical bold text | No | 20% (shops) | 40 to 50% | 5% | 0% |
| **置き看板 / A型看板 / スタンド看板** (pavement boards) | On pavement against façade or at curb | A-board 0.45 × 0.9 m; lit stand box 0.4–0.6 × 1.2–1.6 m [img] | Menus, photos, chalkboards; wood-framed for cafés | Stand boxes often lit | 15% | 50 to 70% of restaurants | 5% (cafés) | 0% |
| **のれん** (split curtain over entrance) | Hung on rod at door head | w 0.9 to 1.8 m, h 0.45 to 1.2 m [est] | Indigo, white or red with white or black brush text | No | <5% | 10 to 15% of restaurants [est: few in daytime imagery] | <5% | 0% |
| **提灯** (paper lanterns) | Row hung under fascia band or eave of izakaya, at about 2.4 to 2.8 m | dia 0.3 to 0.45 m, 3 to 6 in a row [img] | Red or white with black text | Lit at night | 0% | 5 to 10% | 0% | 0% |
| **テント看板 / オーニング** (canvas awning) | Over 1F shopfront, top just below 2F sill; shed (片流れ) type | Projection 0.6 to 1.2 m, h 0.6 to 0.9 m [img] | Red, dark green, black or striped; shop name on valance | No | 5% | 10 to 15% | <5% | 0% |
| **館名板 / ビル名切り文字** (building name) | Small offices: plate or cut letters above entrance canopy or on pier at 2 to 3 m. Large offices: freestanding monolith 0.5–0.6 × 2.5–2.8 m in granite or stainless, vertical text (SV9). Developments: letters on canopy fascia, or low horizontal monolith 3 × 0.8 m (SV16, SV19). マンション: raised letters on entrance portal or wall (SV5) | Letter h 0.15 to 1.0 m [img] | Silver, bronze or engraved; monochrome | Rarely | 90% | 50% | 70% (マンション) | 100% |
| **テナント案内板** (directory at entrance) | Beside entrance door at eye level, 1.2 to 1.8 m | 0.4–0.6 × 0.6–1.2 m [est] | Stack of white or black strips | Sometimes | 30% | 40% of 雑居ビル | 0% | in lobby |
| **自立看板 / ポールサイン** (pole or pylon sign) | Plot corner or parking entrance | Coin-parking P pylon: disc 0.6 m on post about 3 m. Gas-station and car-dealer pylons not seen [img] | P: yellow disc / green post (SV12); blue P sign at Atago Green Hills | P discs often lit | 10% | 10% | 10% | 5% |
| **コインパーキング設備** (coin-parking equipment) | Gap lots between buildings (demolished plots), about 10 × 12 m, 3 to 8 bays | Tariff board 1.0 × 0.7 m on 2 m post; pay machine 0.5 × 0.4 × 1.4 m; lock flaps per bay; yellow bay lines and numbers [img] | Yellow, green and white | Board lit | 5% of plots | 10% of plots | 10 to 15% of plots | 0% |
| **自動販売機の列** (vending-machine cluster) | Flush against façade or in a 1F recess; also at coin-parking edges | Each machine 1.0 w × 1.83 h × 0.7–0.8 d m [img]; 1 to 3 in a row plus recycle bins | Brand colours: red (Coca-Cola), blue (Asahi), white/red (KIRIN), white (pokka) | Lit | 20% | 40% | 20% | 0% |
| **電柱広告 / 巻付け広告** (pole ads) | Utility poles in lanes, at about 1.8 to 3 m | Wrap 0.3 × 1.5 m [img/est] | Clinic and real-estate ads, 1 to 2 colours | No | – | Most lane poles | Most lane poles | – |
| **街区表示板** (block address plate) | On pier near corner, about 2.2 to 2.5 m | 0.15 × 0.5 m [img] | Blue ground, white text (芝大門二丁目 1) | No | Common | Common | Common | – |
| **掲示板** (community notice board) | Street-side on posts | 1.2 × 0.9 m [img] | Wood or aluminium frame, posters | No | – | – | Seen (SV13) | – |

### 2.2 Placement rules (how signs relate to windows, piers and balconies)

Evidence: SV2, SV3, SV11, SV12, SV18 [img], plus regulations [src].

1. **Vertical slot.** A 袖看板 occupies a "vertical slot" on the outermost pier: the building edge nearest the corner or the side away from neighbours. It may also sit on a pier between two window bays (SV18). It never overlaps a window opening. The Tokyo rule says wall signs "must not cover windows or openings" [src].
2. **Height band.**
   - Bottom edge ≥ 3.5 m over a sidewalk [src]. Observed bottom edges sit at about 3.5 to 5 m, usually at or just above the 2F floor line [img].
   - Top edge ≤ the wall top [src]. Observed tops sit at the 3F/4F window head or 1 to 2 floors under the parapet [img].
   - On buildings of 4 floors or fewer, a single 袖看板 often spans 2F to 3F, about 2.5 to 3 m long [img].
3. **Projection** ≤ 1.5 m from the wall and ≤ 1 m beyond the road boundary [src]. Observed projection is 0.6 to 1.0 m, including a 0.1 to 0.2 m bracket gap [img].
4. **Balconies.** On a マンション with a commercial podium, the shop fascia band sits under the 2F slab, within the podium. Any 袖看板 attaches to the side of the podium pier or the building end wall, below the first balcony. Nothing attaches to balcony fronts. At SV4, a restaurant 袖看板 was fixed on a mansion pier at 2F with its bottom at about 2.6 m [img], so small 0.5 m-projection signs can go lower (the 2.5 m rule) [src].
5. **Fascia band.**
   - Bottom = shopfront head height (2.6 to 3.2 m).
   - Top = underside of 2F window sill, or the slab edge plus about 0.1 m.
   - Width = the tenant's bay; adjacent tenants have separate boxes.
   - Chains extend the band with a matching louvre or vent panel to fill the bay (吉野家 SV3).
6. **Window film** sits on 2F and 3F glass only, one tenant per floor. Lettering fills the window (one huge kanji per pane) or forms a strip along the lower third.
7. **Freestanding name monoliths** stand in the setback planting strip, 1 to 3 m from the building line, on a stone base 0.4 to 0.6 m high [img].
8. **Lane mouths.** Where a lane meets an avenue, several small 袖看板 are visible down the lane at 2F to 4F (SV3). These belong to the lane buildings, not to the corner tower.
9. **Spot-lights and arms:** 2 to 4 gooseneck arm lamps above a fascia, projecting 0.4 to 0.6 m [img].

### 2.3 Floor-by-floor tenant pattern in a typical 雑居ビル here

Evidence: SV2, SV11, SV12, SV15, SV18 and general knowledge. Shares are [est] unless noted.

| Floor | Typical tenant (大門/浜松町 lanes and 第一京浜) | Visible signal |
|---|---|---|
| B1 | Izakaya or bar (some buildings) | Stair sign at entrance, stand box on pavement |
| 1F | Restaurant (定食, ramen, 中華, izakaya), convenience store, chain café, drugstore, lottery kiosk, real-estate agent, clinic; or office lobby/entrance plus one shop | Fascia band, のぼり, A-boards, menu photos on glass, vending machine |
| 2F | Restaurant or izakaya (second-tier), 麻雀 parlour, café, dental/medical clinic, small office | Window film letters (one character per pane), slot in 袖 stack |
| 3F–5F | Small offices (company name on window), bars and snacks (in nightlife buildings), salons, clinics | Small window film; 袖 stack slots |
| 6F+ | Offices or residential units (in mixed マンション) | None, or only a small plate |
| Roof | Equipment | – |

In this area the 雑居ビル are mostly office-leaning. Nightlife stacks are milder than in 新橋 or 赤坂: I saw no full-coverage adult-entertainment façades [img]. Many pencil buildings on 第一京浜 are pure office above 1F, with signage only at 1F [img].

### 2.4 Regulations that explain what you see (cited)

From the 東京都屋外広告物条例 rules booklet (2026 edition), 別表第3, via [1] [src]:

- **Projecting signs (建築物から突出する形式):**
  - top ≤ 33 m (residential zones / 指定区域) or ≤ 52 m elsewhere;
  - projection from road boundary ≤ 1 m and from building ≤ 1.5 m;
  - bottom ≥ 3.5 m above a sidewalk (2.5 m if projection past the road boundary ≤ 0.5 m), ≥ 4.5 m where there is no sidewalk;
  - top must not exceed the top of the wall;
  - structural frame must not be exposed.
- **Wall signs:**
  - top ≤ 33/52 m;
  - must not project beyond the wall outline;
  - must not cover windows or openings;
  - single sign ≤ 100 m² in 商業地域, ≤ 50 m² elsewhere;
  - total ≤ 3/10 of the wall area;
  - same-content signs ≥ 5 m apart.
- **Rooftop signs:**
  - on fireproof buildings, sign height ≤ 2/3 of the height from ground to the mounting point;
  - top ≤ 33 m (residential zones / 指定区域) or ≤ 52 m elsewhere;
  - must not project beyond the wall plane;
  - on wooden buildings, top ≤ 10 m.
- **Ground signs (広告塔/広告板 on land):**
  - height ≤ 10 m (13 m in some 商業地域 cases);
  - same 1 m / 3.5 m / 4.5 m road-projection rules.
- **Zones:**
  - In low-rise and mid-high-rise exclusive residential zones, no rooftop or projecting signs; total display area is about 5 m² (other listed zones about 10 m²; the table layout was ambiguous, so verify).
  - Signs are in principle prohibited in 第一種/第二種低層・中高層住居専用地域 (条例第6条) [2].
  - Standing boards may not be put on utility poles or street-light poles (条例第7条第2項) [2].

From the 港区 屋外広告物 guideline summary [3] [src]:
- avoid rooftop signs where there are few;
- avoid high chroma and many colours;
- the base colour of a wall sign should harmonise with the building's exterior;
- avoid flashing or over-bright light;
- in principle, no LED screens on upper floors (place video signs low);
- in the 三田通り special district, signs must not block views of Tokyo Tower, and mid/upper signs should be low-chroma or box-letter types concentrated low;
- 芝公園周辺 is a 景観形成特別地区.

**How this maps to what I saw:**
- Residential-zone rules explain the near-absence of signs in 東麻布 and 三田 back streets (C).
- The 3.5 m bottom and wall-top limits explain why 袖看板 start at the 2F line and stop below the parapet.
- The Minato guideline explains the low-chroma upper floors and the absence of rooftop billboards around 芝公園 and 東京タワー.

---

## 3. Part 2: Building exteriors

### 3.1 Wall type table

Frequency columns: share of building faces on that street type [img]. Building-kind affinity is given in the first column.

| Wall type (日本語) / where it appears | Colour range (hex) | Pattern and real dimensions | Joint | Gloss | Weathering | A | B | C | D |
|---|---|---|---|---|---|---|---|---|---|
| **磁器タイル 45二丁** (porcelain mosaic, 45×95 mm). Small office, 雑居ビル, clinic, マンション | Pale blue-grey #b8c0c9, #c9cfd6; white #e8e6e1; warm grey #9e9f9f; charcoal #4a4544 | 45×95 mm tile [est], 5 mm joints → 50×100 module [est]; running or stack bond; reads as fine horizontal hatching from the street | Light grey #c8c8c4, lighter than tile | Semi-gloss: specular streaks in sun (SV3, SV8) | Dark streaks under window corners and sills; darker band at base; rarely efflorescence | 20% | 30% | 30% | 0% |
| **磁器タイル 二丁掛** (60×227 mm brick-proportion tile). マンション (1980s–2000s), small office | Tan/orange #c99a6e, #d6a77b, #b98a5f; grey-beige #a59d93; dark brown #4b403d; red-brown #8a3d31, #9a4c37 | 60×227 mm [src]; joint about 8–10 mm [est] → about 70 × 237 module; stretcher (half) bond; ±5% per-tile tone variation clearly visible (SV5) | Light grey or cream | Matte to satin | Joint staining; rust streaks from railings; darkening at base | 15% | 25% | 35% | 0% |
| **小口 / レンガタイル** (brick-look, 60×108 mm or rustic). Older offices, 1970s–80s マンション | Red-brown #8d4034, #a65b44; orange-red #c0593f | 60×108 mm [est] or 二丁掛 in brick colour; often with white horizontal bands at floor lines (SV12) | Grey | Matte | Dark grime, efflorescence near base | 5% | 10% | 10% | 0% |
| **50角 / 小型モザイク** (45×45 mm square). 1970s buildings, piers | Grey #8a8f93; beige | 45×45 mm, 5 mm joint [est]; square grid (SV3 pier) | Light | Glossy | Grime at base, missing tiles | 5% | 10% | 5% | 0% |
| **吹付タイル / リシン / 塗装** (sprayed textured coating or paint on concrete). 1960s–80s マンション and apartments, side and back walls, houses | Beige #d9c9b1; warm grey-brown #8b7d72; chocolate #5b443b; white #e9e6df | No module; orange-peel texture. Visible lines only at floor slabs and window frames; construction joints (誘発目地, crack-control joints) every 3 to 4 m [est] | – | Matte | Strong rain streaks under sills and parapets; algae on north faces; hairline cracks | 10% | 15% | 20% | 0% |
| **ALC / 押出成形セメント板 (ECP)** (panel walls). Small offices, warehouses, side walls, new low-cost buildings | White #e9e8e4, light grey #c9c9c6 | Panel width 600 mm [est]; vertical joints every 0.6 m when panels run vertically, or horizontal joints every 0.6 m on horizontally laid ECP; long joints at floor lines; sealant joints 10–20 mm [est]. At SV4 the large white panels read as about 1.8 m bays [img]. ECP thickness 60/75/100 mm [src] | Sealant, slightly darker grey | Matte paint | Grey streaks at joints, rust drips from fixings | 5% | 10% | 5% | 0% |
| **打放しコンクリート** (exposed concrete). Design マンション, small offices, houses | #b8b7b2, #a9a8a3, darker #8f8e8a | Formwork panels 900×1800 mm [est]; at SV13 panel joints form a brick-like grid with 6 Pコン holes per panel (2 cols × 3 rows) [img]; hole spacing ≈ 450 × 600 mm [est]; hole dia about 25–30 mm [est] | Formwork lines slightly darker | Matte, slightly mottled | Dark streaks below every ledge, green algae, efflorescence | 3% | 5% | 10% | 5% |
| **石張り** (granite or limestone panels). Office base or full height; luxury マンション | Red-brown granite #8b6f67, #9a6857; grey thermal granite #7d7b7a; dark #4c4645; limestone-beige #d7cab5; pink-beige #b38c84 | Panels 600×900 to 900×1200 mm [img/est]; polished (mirror reflections) or flamed (matte); V-groove reveal lines at floor levels (SV15) | 6–8 mm sealant, dark | Polished = high; flamed = low | Light; darker base, soot under ledges | 30% (base) / 15% (full) | 10% | 5% (luxury) | 30% (podium) |
| **金属パネル / アルミスパンドレル** (aluminium panels or spandrels). Offices 1980s–2020s | Silver #a9adb2; white #dcdcd8; blue-grey #6b7b8d; charcoal #3a3b3d | Square panels about 1.2 m [img] or horizontal spandrel bands 1.0–1.3 m tall between ribbon windows [img]; ribbed louvre panels with 50–100 mm ribs (SV6, SV16) | Narrow dark | Satin metallic | Little; dust lines | 25% | 5% | 0% | 30% |
| **カーテンウォール** (glass curtain wall). Towers, new offices | Reflective blue #4f78a8, blue-green #8fb3b5, grey glass #6e7a80 | Mullion spacing 1.2–1.8 m [img/est]; floor-to-floor 3.8–4.2 m with spandrel glass band; vertical fins 0.2–0.5 m deep on some (Atago Green Hills, SV19) | Mullion colour: silver, white or black | High | Clean | 20% | 0% | 0% | 60% |
| **ガラスブロック** (glass block). Stair windows of 1980s 雑居 and マンション | Pale green-white | 190×190 mm blocks [est] | Grey mortar | Glossy | Grime in joints | <5% (not clearly seen) | <5% | <5% | 0% |
| **窯業系サイディング** (fibre-cement siding). Houses, small new 3F buildings | Charcoal #3c3c3e; beige; white | Boards 455 mm tall × 3030 mm long [est]; stone- or brick-strip relief; vertical joints every about 3 m with sealant | Sealant | Matte | Sealant discolouration | 0% | <5% | 10% | 0% |
| **トタン / 金属サイディング** (corrugated metal). Old wooden houses and sheds | Rusty brown, faded white | Corrugation pitch 76 mm [est] | – | Matte | Rust | 0% | 5% | 5% | 0% |
| **モルタル** (plaster on wooden houses) | Cream #e6dcc4, beige #d8c8b0 | No module; dark wood or aluminium trim | – | Matte | Cracks, streaks | 0% | 5% | 10% | 0% |
| **木調ルーバー** (wood-look horizontal louvres on balcony fronts). New マンション | Orange-brown #b0643c | Slats about 100 mm, gap about 30 mm [img/est] | – | Satin | – | 0% | <5% | 5% | 5% |

Frequency by building kind (dominant skin) [img]:

| Building kind | Most common skins (rough share) |
|---|---|
| Small office / 雑居ビル (3–10F) | 45二丁 tile 35%; stone base + tile above 20%; metal panel 15%; painted or sprayed 15%; ALC/ECP 10%; exposed concrete 5% |
| Large office (10F+) | Metal spandrel + ribbon windows 35%; curtain wall 30%; granite punched windows 25%; precast concrete (1970s) 10% |
| マンション (5–15F) | 二丁掛 or 45二丁 tile 55%; sprayed/painted 25%; exposed concrete 5%; stone (luxury) 5%; mixed with louvres or glass 10% |
| Small アパート (2–3F) | Siding 40%; sprayed/mortar 30%; tile 20%; ALC 10% |
| Detached house | Siding 45%; mortar 30%; exposed concrete 10%; tile 10%; wood/metal 5% |
| Hotel (浜松町, 芝公園) | Tile or precast with punched windows; tower curtain wall [est, not specifically surveyed] |
| Temple/shrine-adjacent | Low walls with stone 門柱 (gate posts), plaster/earth-colour walls, 瓦 roofs; nearby buildings use dark brown tile or brick (大門通り SV18) [img] |

### 3.2 Colour distribution on one building (patterns to implement)

Frequencies are shares of buildings in the sample where the pattern is visible from the street [img].

1. **Base / body split (≈60% of non-residential, ≈40% of マンション).** 1F (sometimes up to 2F) in darker stone or dark tile. Examples: grey granite base under a red-granite pencil office (SV15); dark tile skirting (腰, 0.6 m) under beige plaster (SV4). Base value is 1 to 3 Munsell steps darker than the body [est].
2. **Spandrel vs window band (≈70% of offices).** Horizontal stripes: a light spandrel band (white, silver or pale grey; 1.0–1.3 m) alternates with a dark glass ribbon (1.6–2.0 m) (SV6, SV16). Pier-and-spandrel grids (granite piers, recessed windows) make the opposite, vertical rhythm.
3. **Balcony fronts vs wall (≈80% of マンション).** Balcony parapets in a lighter tone or different material from the wall behind:
   - beige/sand balcony bands on a grey wall (SV2);
   - cream tile balcony fronts on a tan 二丁掛 wall (SV5);
   - white precast fronts on a grey-brown sprayed wall (SV4);
   - glass or frosted-glass fronts (new and luxury);
   - wood-look louvres (new).

   The wall behind the balcony (inside, under the slab) is usually darker and in shadow, which gives strong horizontal stripes.
4. **Two-tone tile: end wall or stair core darker (≈30% of post-2000 マンション).** Dark charcoal tile on the corner pier, end wall or stair/elevator core; white or light tile on the balcony face (SV14). Some buildings put a vertical feature strip (one bay wide) in an accent tile.
5. **External stair as an accent (≈20% of マンション/雑居 have a visible external stair).** Galvanized grey is most common. Some are painted in a contrasting colour: ochre-yellow #c19a3a (SV13), white, or dark brown.
6. **Top band / parapet (most buildings).** Aluminium coping (silver line, 0.1–0.3 m). Some have a lighter or darker parapet band 0.6–1.0 m tall, or a recessed top floor.
7. **Side and back walls plainer (≈90%).** Same colour family but cheaper material, typically painted or sprayed instead of tile, with few windows. On pencil buildings the exposed side wall above the neighbour is often a different, plainer tone.
8. **Accent elements (≈10–15%).** Small saturated accents limited to a few % of the façade: orange squares on a pier (SV15), red balcony panels on a charcoal building (SV5), coloured window frames. This matches the Tokyo rule that accent colours stay at 1/20 to 1/5 of each façade [src].
9. **Within-tile variation.** Tile walls are never one flat colour. 二丁掛 shows per-tile tone variation of about ±5–8% in value, and older buildings show grime gradients: darker at the bottom 1 m and under sills.

Colour rules from regulation [src] (Tokyo landscape plan; 港区 uses the same structure):
- Base colour on ≥ 4/5 of each façade.
- Hue 0R–4.9YR: chroma ≤ 4 (value < 8.5) or ≤ 1.5 (value ≥ 8.5).
- Hue 5YR–5Y: ≤ 4 (≤ 2 if value ≥ 8.5) in the quoted table. Other axes allow up to 6.
- Other hues: ≤ 2 (≤ 1 if value ≥ 8.5).
- Accent ≤ 5% (general) or ≤ 1/5 (some special districts).
- 港区 caps 強調色 (contrast colour) at ≤ 1/5 and アクセント色 (accent colour) at ≤ 1/20 of each façade [4][5].

A generator should draw wall base colours from low-chroma warm greys, beiges and browns, plus whites and charcoals. Blue-grey and green-grey tones should stay very low in chroma.

### 3.3 Small exterior elements (where they sit, typical sizes)

All sizes [img] unless marked.

| Element | Where | Typical size and look |
|---|---|---|
| **非常階段** (external steel stair) | Side or rear wall of マンション and 雑居ビル; sometimes on the street-facing end (SV1, SV13, SV20) | Width 0.9–1.2 m, landing depth about 1.2 m, full building height; galvanized grey, white, or painted. Mesh or bar guards; on some buildings a full solid or perforated screen |
| **室外機** (AC condenser) | On every マンション balcony floor, visible through or above the parapet. On wall brackets on side walls (SV13). Rooftop clusters on offices | 0.8 w × 0.6 h × 0.3 d m; white/beige; rooftop units larger (1–1.5 m) in rows |
| **冷媒管・配管カバー** (refrigerant pipes and covers) | Running across side walls from condenser to windows | Ivory duct 0.07–0.1 m wide |
| **竪樋** (downpipe) | Building corners and between bays; on balconies | 75–100 mm dia [est]; beige, grey or brown matching wall |
| **庇** (small canopy/eave) | Over entrances (1F) and over each window on older buildings | Projection 0.3–0.6 m over windows, 1–2 m over entrances |
| **手すり** (balcony railings) | Balconies | Solid parapet with aluminium top rail (most common); vertical aluminium bars (1980s–2000s, brown or silver); frosted or clear glass (2010s+); black steel bars (1970s). Height 1.1 m [est] |
| **シャッター** (roller shutter) | 1F shops, garages, podiums (SV4, SV18) | Width 2.5–5 m; grey steel slats; shutter box 0.3–0.4 m at head |
| **郵便受け** (mailboxes) | Inside entrance halls of マンション; on fence for houses | Banks of small doors (not visible from street) |
| **給水タンク / 高置水槽** (elevated water tank) | Roofs of pre-1990s buildings, on a steel frame stand | FRP panel tank 2–3 m cube on 2–3 m stand [est]; white/cream |
| **キュービクル** (high-voltage switchgear cabinet) | Rooftop or ground-level (SV12 had a ground pad-mount box) | 1.5–3 w × 2 h × 1 d m; grey steel |
| **避雷針** (lightning rod) | Roof corners or parapet of buildings above 20 m | Thin rod 1–2 m [est] |
| **アンテナ** (TV antenna) | Houses and older マンション roofs; satellite dishes on balconies | Yagi 1–2 m; dish 0.45 m |
| **目隠しルーバー** (privacy/equipment louvres) | Screening rooftop equipment, stair cores, balconies | Vertical black/silver louvres (SV15: full-height black louvre screen on core) |
| **面格子** (window grilles) | Ground and low-floor windows of small buildings | Diamond mesh or bars, aluminium (SV11) |
| **出窓 / 雨戸シャッター** (bay windows / shutter boxes) | 1990s マンション, houses | Bay windows 0.3–0.5 m projection (SV14); shutter box 0.25 m over window |
| **ベントキャップ** (vent hoods) | Rows under windows on side walls (SV4) | 0.15 m round hoods |
| **送水口 / 消火栓** (fire department connection / hydrant) | Building base, red standpipes (SV20) | 0.6 m high |
| **電柱 + 電線** (poles and wires) | Lanes (B, C) at 25–30 m spacing [img]; avenues mostly undergrounded | Concrete pole 0.3–0.4 m dia, 12–15 m tall, transformer cans, dense wires crossing streets |
| **ガードパイプ** (guard pipe) | Sidewalk edges | 港区: green decorative steel (old curvy design) or simple green/white pipe, 0.8 m tall |
| **カーブミラー** (traffic mirror) | Lane intersections | Orange pole with 1–2 round mirrors 0.6–0.8 m |
| **歩道橋** (pedestrian bridge) | Avenues (日比谷通り, 環状2号 side) | Steel deck 2–3 m wide at about 5 m height, grey/green; carries blue road signs |
| **擁壁** (retaining wall) | 麻布台, 愛宕 slopes | Concrete with 75 mm weep holes on about 2 m grid [img/est], or 間知石 granite-block walls; 2–8 m tall |

---

## 4. Per-street-type profiles

### A. Big avenues (第一京浜 at 大門/浜松町, 桜田通り at 飯倉/神谷町, 日比谷通り at 芝公園, 大門通り)
- **Building mix [img]:** large offices 40%; small/pencil offices and 雑居 30%; マンション (incl. towers) 25%; other (hotel, hospital, institutional) 5%.
- **Heights and plots:** 8–15F at the street line, towers behind; frontage 5–30 m.
- **Sign density:** low above 1F. About 30–40% of buildings have 1F commercial signs (chains, convenience stores, clinics, banks). 袖看板 on about 10–15% (concentrated on 第一京浜 near 大門 and on 大門通り). Building name plates on about 90%.
- **Walls:** stone bases (grey or red granite); metal spandrels with ribbon windows; glass curtain walls; pale 45二丁 tile on pencil buildings; some brick-red tile.
- **Colours:** greys #7d7b7a–#a9adb2, whites #dcdcd8, red-brown granite #8b6f67/#9a6857, charcoal #3a3b3d, blue glass #4f78a8.
- **Street furniture:** ginkgo or zelkova trees (on 日比谷通り these hide buildings up to about 5F), guard rails, signal gantries, blue 案内標識, subway entrances, 首都高 overhead at the south end of 第一京浜.

### B. Small commercial back streets (芝大門1–2 lanes, 浜松町1–2 lanes)
- **Building mix [img]:** 雑居/small office 55%; マンション with commercial 1F 25%; tiny old wooden houses or shops 10%; offices 10%. Coin-parking gaps on about 10% of plots.
- **Heights and plots:** 3–10F, frontage 5–10 m; lanes 4–6 m with no or narrow sidewalk; paver or asphalt surface.
- **Sign density:** highest in the area.
  - 1F: fascia on 60–70%;
  - 袖看板: 35–45%;
  - window film: 20–30%;
  - pavement: のぼり on 40–50% of shops; boards on 50–70% of restaurants;
  - 提灯 or awning: 10–20%;
  - vending machines: 40%.
- **Walls:** 45二丁 and 50角 tile in greys and beiges; dark brown tile; sprayed paint on マンション; white ALC; brick-red tile; occasional black metal or wood shopfront cladding.
- **Colours:** #9e9f9f, #8b7d72, #4b403d, #e9e8e4, #a65b44, plus sign reds, oranges and yellows at 1F.
- **Clutter:** 電柱 with wrap ads, dense overhead wires, AC units on side walls, gas meters, garbage bags, bicycles, potted plants.

### C. Mixed residential (東麻布 1–3, 三田 1/2 edge, 麻布台 slopes, 芝公園1 side streets)
- **Building mix [img]:** マンション (4–12F) 55%; small アパート 10%; detached houses (old wooden and new 3F) 20%; small offices and clinics 10%; coin parking 5%.
- **Sign density:** very low, about 5–10% of buildings (cafés, clinics, a few shops).
  - Name plates on マンション: about 70%.
  - Coin-parking P signs: 1–2 per block.
  - Vending machines: about 20% of blocks have one.
- **Walls:**
  - 二丁掛 tile in tan/orange or grey-beige with lighter balcony fronts;
  - dark brown or charcoal tile;
  - two-tone new rental マンション (charcoal end wall, white balcony face);
  - beige painted 1970s concrete;
  - red-brown brick tile;
  - charcoal siding on new houses;
  - exposed concrete design マンション;
  - mortar wooden houses with 瓦 roofs.
- **Colours:** #c99a6e, #d6a77b, #a59d93, #6a5c57, #4a4544, #e8e6e1, #d9c9b1, #8d4034, #3c3c3e, #b8b7b2.
- **Clutter:** green ガードパイプ, カーブミラー, 電柱 and wires, small 稲荷 shrines and notice boards, bicycles.
- **Luxury and embassy pockets (麻布台):** stone or limestone panels, frosted glass balconies, porte-cochère, guard booth, no signs at all.

### D. New large developments (虎ノ門ヒルズ, 愛宕グリーンヒルズ, 麻布台ヒルズ edges)
- **Building mix:** towers 40–60F plus podiums; sometimes small retained older buildings at the edges.
- **Sign density:** commercial signs about 0% on the exterior (retail sits inside or in the podium, with discreet letters).
  - Name in silver cut-out letters on the canopy fascia (about 1 m letters) or on a low horizontal granite monolith.
  - Flagpoles; blue wayfinding pylons; parking 'P' signs at car entrances.
- **Walls:**
  - curtain wall with vertical fins or deep mullions;
  - dark grey ribbed metal or stone podium;
  - rough granite retaining walls along 愛宕山;
  - for 麻布台ヒルズ, organic stepped podium roofs with planting [est, not surveyed at street level].
- **Colours:** #3d3e41, #6e7a80, #8fb3b5, silver mullions, white fins; landscape greens.
- **Setback:** 5–8 m planted strip [img] with interlocking pavers.

---

## 5. Source log

### 5.1 Street View locations (Google Street View, viewed via Chrome on 2026-12-20)
URL pattern for each: `https://www.google.com/maps/@LAT,LNG,3a,90y,HEADINGh,100t/data=!3m4!1e1!3m2!1s<PANO_ID>!2e0`

| # | Street type | Place | Coordinates | Pano ID | Imagery date | Headings viewed |
|---|---|---|---|---|---|---|
| SV1 | A | 第一京浜 east side, 浜松町1丁目 near 大門 | 35.65624, 139.75454 | xfYCLcYeZIUDkGHYUy1CXg | Nov 2025 | 114 |
| SV2 | A/B | Same pano, west side (芝大門1) | same | same | Nov 2025 | 290 |
| SV3 | B | 大門通り × 芝大門2-1 corner (吉野家) | 35.65679, 139.75327 | 65iVRsBtfoJtCOUfBEDPTQ | Oct 2022 | 280, 240, 60 |
| SV4 | B | 芝大門2丁目 N-S back lane | 35.65662, 139.75325 / 35.65631, 139.75321 | pt5b36z-VpIbjQG3jNlYJA / jh-J3-p0xanEWmXvJ6MoUA | Oct 2022 | 235, 120, 200 |
| SV5 | C | 東麻布2丁目 residential street | 35.65624, 139.74147 | lkkXTUtXExPBqu5OFNE-jg | Sep 2022 | 331, 160, 250 |
| SV6 | A | 桜田通り (国道1号) 飯倉/麻布台1 near 神谷町 | 35.66069, 139.74327 | m2PGsWjwspTaKALFFihf8g | Oct 2026 | 286, 20, 130 |
| SV7 | C/D | 麻布台 slope south of 麻布台ヒルズ (embassy area) | 35.65948, 139.74019 | 8AL8lvzh_liDQalhe12Ssw | Nov 2026 | 118, 300 |
| SV7b | (historic) | 麻布台 old lanes, user photosphere, pre-麻布台ヒルズ | 35.66139, 139.74169 | CIHM0ogKEICAgID4tZnYXQ (photosphere) | Feb 2019 | 235 |
| SV8 | A/D | 愛宕1丁目 next to 愛宕山 | 35.66502, 139.74970 | Rb16JF76LrwPXQk9-3iRkQ | Dec 2026 | 316, 120, 30 |
| SV9 | C/A | 芝公園1丁目 side street east of 日比谷通り near 御成門 | 35.66000, 139.75181 | IW6M4QYGXDmJhzIXyOOZ6w | Oct 2022 | 30, 300, 170 |
| SV10 | A | 日比谷通り at 芝公園 park edge | 35.65962, 139.75088 | ra5oy28Bordye1VMX5U1SA | Oct 2026 | 198, 90, 10 |
| SV11 | B | 浜松町2丁目 lane east of 第一京浜 | 35.65398, 139.75512 | HWRSU6bwW_twSheJdT6ncw | Sep 2022 | 354, 90, 180 |
| SV12 | B | 芝大門1丁目 N-S lane west of 第一京浜 (coin parking) | 35.65777, 139.75429 | hAgUaFOefa7x3Vd7uM9NhQ | Oct 2026 | 97, 0, 190 |
| SV13 | C | 三田 (1/2丁目 edge) residential crossing west of 桜田通り | 35.65097, 139.74435 | 7V9nucg94IjTPb8WwnEhEA | Oct 2023 | 353, 170 |
| SV14 | C | 東麻布1-2丁目 junction near 赤羽橋 | 35.65619, 139.74393 | hMhYKjmy_C2Rq1Z3S_1wVw | Sep 2022 | 293, 30, 210 |
| SV15 | A | 第一京浜 at 芝2/浜松町2, near 金杉橋 and 首都高 | 35.65362, 139.75418 | nH8onMCC2FzCm44PEcx53A | Nov 2026 | 108 |
| SV16 | D | 虎ノ門ヒルズ森タワー south side | 35.66720, 139.74991 | 8LyENY9iltIvshY9CPQUhA | Sep 2022 | 146 |
| SV17 | A/park | 芝公園4丁目 park road SE of 東京タワー | 35.65707, 139.74617 | gtnP6XH7UBbRuD_yX4idCw | Dec 2026 | 280, 20 |
| SV18 | A/B | 大門通り near 増上寺大門 (view to 東京タワー) | 35.65709, 139.75157 | jmuKmfkIMg_9xKxUyGtcPg | Mar 2025 | 12, 190, 280 |
| SV19 | D/A | 愛宕下通り at 愛宕グリーンヒルズ MORI Tower | 35.66245, 139.74946 | Ggfbfpid1EY8zu47Tvg8Vw | Dec 2026 | 220, 100 |
| SV20 | B | 浜松町1丁目 lane west of 第一京浜 | 35.65515, 139.75350 | hh3mCy0oO2_kFd5QLXri2w | Apr 2015 (old) | 88 |

Also seen but not used as a street sample: a rooftop photosphere near 浜松町 (35.66604, 139.75660; user upload) and an indoor 大門駅 concourse pano.

### 5.2 Web sources
1. 東京都都市整備局, 屋外広告物のしおり 2026 (rules and 別表), pp. 61–95: https://www.toshiseibi.metro.tokyo.lg.jp/documents/d/toshiseibi/kou-siori2026-p61-95_booklet. Projecting, wall, rooftop and ground sign numeric limits; residential area limits.
2. Same, pp. 44–60 (条例本文): https://www.toshiseibi.metro.tokyo.lg.jp/documents/d/toshiseibi/kou-siori2026-p44-60_booklet. Prohibited zones (第6条), poles (第7条), commercial area total (第22条).
3. 港区 屋外広告物ガイドライン 概要版: https://www.city.minato.tokyo.jp/documents/80567/gaiyoban_web.pdf. Low chroma, rooftop restraint, no upper-floor LED, 三田通り and 芝公園周辺 special districts.
4. 港区 景観計画 色彩基準: https://www.city.minato.tokyo.jp/documents/6595/shikisaikijun.pdf. Base colour ≥ 4/5, 強調色 ≤ 1/5, アクセント色 ≤ 1/20 per façade; special-district tables (numeric Munsell tables were garbled in extraction).
5. 東京都 景観色彩ガイドライン: https://www.toshiseibi.metro.tokyo.lg.jp/kenchiku/keikan/tokyo_color_guideline_02.pdf. Munsell base-colour table quoted in §3.2; general-area accent ≤ 5%.
6. All About, タイル外壁 article: https://allabout.co.jp/gm/gc/470359/. 二丁掛 = 60×227 mm.
7. 建築研究所 資料 (外壁構法): https://www.kenken.go.jp/japanese/contents/publications/data/145/4.pdf. ECP thicknesses 60/75/100 mm; ALC/ECP vertical and horizontal mounting methods.
8. Wikipedia 雑居ビル: https://ja.wikipedia.org/wiki/雑居ビル. Tenant mix (small bars and restaurants, lenders, offices) and the issue of signs blocking windows.
9. Checked but not useful for numbers: https://www.rakuten.co.jp/ceracore/contents/outerwalltile/ (confirms 227×60 二丁掛 product), https://advan.co.jp/download/tile_ins.pdf (joint width 3 mm typical for modern large tiles), https://ja.wikipedia.org/wiki/タイル.
