"""Builds the Chamber Utilisation Dashboard user handbook (.docx).

Usage, from the repo root, with the preview server on :8424 (PREVIEW=1):
  node docs/handbook/screenshots.js docs/handbook/shots
  python3 docs/handbook/build_handbook.py docs/handbook/shots docs/Chamber-Utilisation-Handbook.docx
Needs python-docx. Screenshots use the preview's made-up data; every caption says so.
"""
import re
import sys
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

SHOTS = Path(sys.argv[1])
OUT = Path(sys.argv[2])

INK = RGBColor(0x0F, 0x17, 0x2B)
INK2 = RGBColor(0x45, 0x55, 0x6C)
INK3 = RGBColor(0x62, 0x74, 0x8E)
BRAND = RGBColor(0x14, 0x47, 0xE6)
HEAD_FILL = "E8EEF9"
NOTE_FILL = "EFF6FF"
BORDER = "CAD5E2"
FONT = "Calibri"
TEXT_W = Cm(16.5)

doc = Document()

# ---------------------------------------------------------------- page and styles
sec = doc.sections[0]
sec.page_width, sec.page_height = Cm(21), Cm(29.7)
sec.left_margin = sec.right_margin = Cm(2.25)
sec.top_margin, sec.bottom_margin = Cm(2.2), Cm(2.0)
sec.different_first_page_header_footer = True


def set_font(style, size, bold=None, color=INK, italic=None):
    style.font.name = FONT
    style.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    style.element.rPr.rFonts.set(qn("w:ascii"), FONT)
    style.element.rPr.rFonts.set(qn("w:hAnsi"), FONT)
    style.font.size = Pt(size)
    style.font.color.rgb = color
    if bold is not None:
        style.font.bold = bold
    if italic is not None:
        style.font.italic = italic


normal = doc.styles["Normal"]
set_font(normal, 10.5, color=INK)
normal.paragraph_format.space_after = Pt(6)
normal.paragraph_format.line_spacing = 1.15

for name, size, before, after in [("Heading 1", 18, 0, 10), ("Heading 2", 13.5, 16, 6), ("Heading 3", 11.5, 12, 4)]:
    st = doc.styles[name]
    set_font(st, size, bold=True, color=INK if name != "Heading 3" else INK2)
    st.paragraph_format.space_before = Pt(before)
    st.paragraph_format.space_after = Pt(after)
    st.paragraph_format.keep_with_next = True

set_font(doc.styles["List Bullet"], 10.5, color=INK)
doc.styles["List Bullet"].paragraph_format.space_after = Pt(3)


# ---------------------------------------------------------------- helpers
TBL_PR_ORDER = ["tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize", "tblStyleColBandSize", "tblW", "jc",
                "tblCellSpacing", "tblInd", "tblBorders", "shd", "tblLayout", "tblCellMar", "tblLook", "tblCaption", "tblDescription"]
TC_PR_ORDER = ["cnfStyle", "tcW", "gridSpan", "hMerge", "vMerge", "tcBorders", "shd", "noWrap", "tcMar", "textDirection",
               "tcFitText", "vAlign", "hideMark"]
TR_PR_ORDER = ["cnfStyle", "divId", "gridBefore", "gridAfter", "wBefore", "wAfter", "cantSplit", "trHeight", "tblHeader",
               "tblCellSpacing", "jc", "hidden"]


def place(parent, child, order):
    """Puts `child` into `parent` where the schema's sequence wants it, replacing one of the same kind."""
    name = child.tag.split("}")[1]
    for old in parent.findall(qn(f"w:{name}")):
        parent.remove(old)
    later = order[order.index(name) + 1:]
    for i, existing in enumerate(parent):
        if existing.tag.split("}")[1] in later:
            parent.insert(i, child)
            return
    parent.append(child)

def rich(p, text, size=None, color=None):
    """Adds text to a paragraph; **bold** and *italic* are honoured."""
    for part in re.split(r"(\*\*[^*]+\*\*|\*[^*]+\*)", text):
        if not part:
            continue
        if part.startswith("**"):
            r = p.add_run(part[2:-2])
            r.bold = True
        elif part.startswith("*"):
            r = p.add_run(part[1:-1])
            r.italic = True
        else:
            r = p.add_run(part)
        if size:
            r.font.size = Pt(size)
        if color:
            r.font.color.rgb = color
    return p


def para(text="", **kw):
    return rich(doc.add_paragraph(), text, **kw)


def h1(text, new_page=True):
    if new_page:
        doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        # The empty paragraph holding the break should not add space.
        doc.paragraphs[-1].paragraph_format.space_after = Pt(0)
    return doc.add_heading(text, level=1)


def h2(text):
    return doc.add_heading(text, level=2)


def h3(text):
    return doc.add_heading(text, level=3)


def bullets(items):
    for it in items:
        rich(doc.add_paragraph(style="List Bullet"), it)


def steps(items):
    """Numbered steps, restarting at 1 every time."""
    for i, it in enumerate(items, 1):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.left_indent = Cm(0.75)
        pf.first_line_indent = Cm(-0.75)
        pf.space_after = Pt(3)
        pf.tab_stops.add_tab_stop(Cm(0.75))
        r = p.add_run(f"{i}.\t")
        r.bold = True
        r.font.color.rgb = BRAND
        rich(p, it)


def shade(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    place(tcPr, shd, TC_PR_ORDER)


def borders(table, color=BORDER, size=4, inner=True):
    tblPr = table._tbl.tblPr
    b = OxmlElement("w:tblBorders")
    edges = ["top", "left", "bottom", "right"] + (["insideH", "insideV"] if inner else [])
    for edge in ["top", "left", "bottom", "right", "insideH", "insideV"]:
        e = OxmlElement(f"w:{edge}")
        if edge in edges:
            e.set(qn("w:val"), "single")
            e.set(qn("w:sz"), str(size))
            e.set(qn("w:color"), color)
        else:
            e.set(qn("w:val"), "nil")
        b.append(e)
    place(tblPr, b, TBL_PR_ORDER)


def cell_margins(table, top=70, bottom=70, left=110, right=110):
    tblPr = table._tbl.tblPr
    m = OxmlElement("w:tblCellMar")
    for side, v in [("top", top), ("left", left), ("bottom", bottom), ("right", right)]:
        e = OxmlElement(f"w:{side}")
        e.set(qn("w:w"), str(v))
        e.set(qn("w:type"), "dxa")
        m.append(e)
    place(tblPr, m, TBL_PR_ORDER)


def widths(table, cms):
    table.autofit = False
    grid = table._tbl.tblGrid
    for gc, w in zip(grid.findall(qn("w:gridCol")), cms):
        gc.set(qn("w:w"), str(int(Cm(w).twips)))
    for row in table.rows:
        for cell, w in zip(row.cells, cms):
            cell.width = Cm(w)


def repeat_header(row):
    trPr = row._tr.get_or_add_trPr()
    h = OxmlElement("w:tblHeader")
    h.set(qn("w:val"), "true")
    place(trPr, h, TR_PR_ORDER)


def no_split(row):
    trPr = row._tr.get_or_add_trPr()
    place(trPr, OxmlElement("w:cantSplit"), TR_PR_ORDER)


def table(headers, rows, cms, fills=None):
    """A reference table: shaded header row, light borders. `fills` shades given (row, col) cells."""
    t = doc.add_table(rows=1 + len(rows), cols=len(headers))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    borders(t)
    cell_margins(t)
    for c, text in enumerate(headers):
        cell = t.rows[0].cells[c]
        shade(cell, HEAD_FILL)
        p = cell.paragraphs[0]
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(text)
        r.bold = True
        r.font.size = Pt(9.5)
    repeat_header(t.rows[0])
    for ri, row in enumerate(rows, 1):
        no_split(t.rows[ri])
        for c, text in enumerate(row):
            cell = t.rows[ri].cells[c]
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.1
            rich(p, text, size=9.5)
            if fills and (ri - 1, c) in fills:
                shade(cell, fills[(ri - 1, c)])
    widths(t, cms)
    gap()
    return t


def gap(pt=4):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = Pt(pt)
    return p


def note(text, label="Tip"):
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    borders(t, color="BEDBFF", inner=False)
    cell_margins(t, 100, 100, 160, 160)
    cell = t.rows[0].cells[0]
    shade(cell, NOTE_FILL)
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run(f"{label}  ")
    r.bold = True
    r.font.color.rgb = BRAND
    rich(p, text, size=10)
    widths(t, [16.5])
    gap()


figure_no = [0]


def figure(name, caption, width=TEXT_W):
    figure_no[0] += 1
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.keep_with_next = True
    p.add_run().add_picture(str(SHOTS / f"{name}.png"), width=width)
    cap = doc.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    cap.paragraph_format.space_after = Pt(10)
    r = cap.add_run(f"Figure {figure_no[0]}. {caption}")
    r.italic = True
    r.font.size = Pt(9)
    r.font.color.rgb = INK3


def figures_side_by_side(items):
    t = doc.add_table(rows=2, cols=len(items))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    borders(t, inner=False, color="FFFFFF", size=0)
    w = 16.5 / len(items)
    for i, (name, caption) in enumerate(items):
        figure_no[0] += 1
        p = t.rows[0].cells[i].paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.add_run().add_picture(str(SHOTS / f"{name}.png"), width=Cm(w - 0.6))
        cp = t.rows[1].cells[i].paragraphs[0]
        cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = cp.add_run(f"Figure {figure_no[0]}. {caption}")
        r.italic = True
        r.font.size = Pt(9)
        r.font.color.rgb = INK3
    widths(t, [w] * len(items))
    gap(8)


def formula(text):
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    borders(t, color=BORDER, inner=False)
    cell_margins(t, 160, 160, 200, 200)
    cell = t.rows[0].cells[0]
    shade(cell, "F8FAFC")
    p = cell.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run(text)
    r.bold = True
    r.font.size = Pt(12)
    widths(t, [16.5])
    gap(8)


def qa(q, a):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(q)
    r.bold = True
    para(a)


def field(p, instr, size, color):
    def run():
        r = p.add_run()
        r.font.size = Pt(size)
        r.font.color.rgb = color
        return r

    for kind in ["begin", "instr", "separate", "result", "end"]:
        r = run()
        if kind == "instr":
            it = OxmlElement("w:instrText")
            it.set(qn("xml:space"), "preserve")
            it.text = f" {instr} "
            r._r.append(it)
        elif kind == "result":
            r.text = "1"
        else:
            f = OxmlElement("w:fldChar")
            f.set(qn("w:fldCharType"), kind)
            r._r.append(f)


# ---------------------------------------------------------------- header and footer
fp = sec.footer.paragraphs[0]
fp.paragraph_format.tab_stops.add_tab_stop(TEXT_W, WD_TAB_ALIGNMENT.RIGHT)
r = fp.add_run("Chamber Utilisation Dashboard  ·  User handbook\tPage ")
r.font.size = Pt(8.5)
r.font.color.rgb = INK3
field(fp, "PAGE", 8.5, INK3)

# ---------------------------------------------------------------- title page
for _ in range(7):
    gap(18)
p = doc.add_paragraph()
r = p.add_run("LG RELIABILITY LAB")
r.bold = True
r.font.size = Pt(10)
r.font.color.rgb = BRAND
p = doc.add_paragraph()
p.paragraph_format.space_after = Pt(4)
r = p.add_run("Chamber Utilisation Dashboard")
r.bold = True
r.font.size = Pt(30)
p = doc.add_paragraph()
p.paragraph_format.space_after = Pt(28)
r = p.add_run("User handbook")
r.font.size = Pt(18)
r.font.color.rgb = INK2
para("What the dashboard shows, how to use it, and how every figure is worked out.", size=11.5, color=INK2)
for _ in range(10):
    gap(18)
para("Version 1.1  ·  20 November 2026", size=9.5, color=INK3)
para("Screenshots in this handbook use sample data. Your dashboard shows LG's live data from IOsense.", size=9.5, color=INK3)

# ---------------------------------------------------------------- contents
h1("Contents")
contents = [
    ("1", "What the dashboard is for"),
    ("2", "Opening the dashboard"),
    ("3", "The screen at a glance"),
    ("4", "Everyday tasks"),
    ("5", "Reference: period, filters, KPI cards, chamber status, utilisation, timeline, test statuses, suggested tests, panels, export"),
    ("6", "Common questions"),
    ("7", "Data source and refresh"),
    ("8", "Glossary"),
]
for n, title in contents:
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(5)
    p.paragraph_format.tab_stops.add_tab_stop(Cm(0.9))
    r = p.add_run(f"{n}\t")
    r.bold = True
    r.font.color.rgb = BRAND
    r = p.add_run(title)
    r.font.size = Pt(11)

# ---------------------------------------------------------------- 1
h1("1. What the dashboard is for")
para(
    "The Chamber Utilisation dashboard shows, on one page, how the lab's 12 reliability chambers are used: "
    "which are running a test, which are switched on but empty, which are switched off, what is booked next, "
    "which pending tests could go where, and what share of chamber time goes to testing. "
    "It reads LG's test logs, test plans and chamber signals live from IOsense."
)

h2("1.1 What it solves")
bullets([
    "**One view of all 12 chambers.** Running tests, bookings and free time sit side by side on one timeline, instead of on twelve separate chamber pages.",
    "**Machine status at a glance.** Each chamber shows whether it is running a test, switched on but idle, or switched off, from its own Runtime signal.",
    "**Pending tests matched to chambers.** Not-started items of approved test plans are listed with the chambers LG suggests for them, including chambers where they can run alongside an identical test already running (clubbing).",
    "**Statuses you can rely on.** The status stored in a test log often lags behind. The dashboard works out each test's status from its dates, the same way LG's own web app does.",
    "**Utilisation without spreadsheets.** Utilisation is calculated the same way every time, for any period, for each chamber and for the whole lab, and goes to Excel in one click.",
    "**Test details in one place.** Part, supplier, quantities, inspector and schedule are one hover or click away.",
])

h2("1.2 Questions it answers")
table(
    ["Question", "Where to look"],
    [
        ["What is running in the lab right now?", "**Total Active Tests** card; blue dots by chamber names"],
        ["Which chambers are switched on but empty?", "**Total Idle Chambers** card; green dots"],
        ["Which chambers are switched off?", "**Total Inactive Chambers** card; grey dots"],
        ["What could go into a chamber next?", "The bulb by its name, or **Suggestions** in the header"],
        ["Which pending tests can run alongside a test already running?", "**Suggestions**: the Clubbing list of each chamber"],
        ["When is a chamber next free?", "Gaps on the timeline; **Next available** in the chamber's side panel"],
        ["How busy were the chambers last month?", "Duration = Previous Month, then **Overall Utilization** and each chamber's %"],
        ["How much chamber time went to one test type or product category?", "**Test type** or **Product category** filter"],
        ["What are the details of a test?", "Hover or click its bar"],
    ],
    [8.5, 8.0],
)

h2("1.3 Who it is for")
table(
    ["Role", "Typical use"],
    [
        ["Lab manager", "Overall utilisation, idle and switched-off chambers, monthly reports"],
        ["Test planner", "Suggested tests per chamber, clubbing, free slots and next availability"],
        ["Test engineer", "Status, progress and details of their tests"],
    ],
    [4.0, 12.5],
)

# ---------------------------------------------------------------- 2
h1("2. Opening the dashboard")
bullets([
    "**Open it from IOsense.** You are signed in automatically; there is no separate password.",
    "It opens on **Current Week**, with every filter set to **All**.",
    "Your view (period, filters and any picked KPI card) is kept in the page address, so reloading the page keeps it.",
    "The sign-in belongs to that browser tab. If the page says **Open this dashboard from IOsense**, the sign-in is missing or has expired: open the dashboard again from IOsense.",
    "A copied link does not carry your sign-in. A colleague who opens it is asked to open the dashboard from IOsense, and then sees the default view.",
])

# ---------------------------------------------------------------- 3
h1("3. The screen at a glance")
para("The page reads top to bottom: choose what to look at, read the four headline figures, then go through the chambers one row at a time.")
figure("overview", "The dashboard on Current Week (sample data).")
steps([
    "**Header.** The title, with **Suggestions** (and how many pending test items can go in now), **Export Excel** and **Refresh** on the right.",
    "**Filter bar.** **Duration** (the date range), then **Chamber**, **Test type**, **Product category** and **Test status**. A **Reset** button appears once anything differs from the default view.",
    "**KPI cards.** Overall Utilization, Total Active Tests, Total Idle Chambers, Total Inactive Chambers.",
    "**Timeline.** One row per chamber and one bar per test. Each chamber name has a status dot and a bulb. The legend (chamber status and test statuses) and the **Daily / Weekly / Monthly** switch sit at its top right.",
    "**Side panels.** A chamber's or a test's details open on the right when you click its name or bar; the bulb or Suggestions opens the suggested tests.",
])
para("A yellow box appears under the cards when the data has a caveat worth knowing, such as test logs without a start date. A red box appears when a refresh or an export fails; the last loaded data stays on screen.")

# ---------------------------------------------------------------- 4
h1("4. Everyday tasks")

h2("4.1 See what is running right now")
steps([
    "Keep **Duration** on Current Week, or pick Today.",
    "Read **Total Active Tests**: the tests In Progress or in Downtime at this moment.",
    "A blue dot by a chamber's name means it is switched on and running a test.",
    "Click the card to show only those tests on the timeline. Click it again to see everything.",
])

h2("4.2 Find a chamber for a pending test")
steps([
    "Click **Suggestions** in the header, or the bulb by a chamber's name.",
    "Pick a chamber tile. **Clubbing** lists the items that can run alongside the identical test already in it; **Ready to start** lists the items it can take because it is free.",
    "Read the item card: plan, samples, how long it has waited, the test condition, and the other chambers it could go into now.",
])
note("A power icon on a tile, or \"(off)\" after a chamber's name, means the chamber is switched off right now. LG may still suggest it; switch it on before loading a test.")

h2("4.3 Find a free slot later")
steps([
    "Set **Duration** to cover the dates you need, for example Current Month.",
    "On each chamber's row, look for gaps to the right of the dashed today line.",
    "Click the chamber's name. Its panel shows **Next available** (when the current test ends) and **Next booking** (when the next test starts).",
])

h2("4.4 Find idle and switched-off chambers")
steps([
    "Keep a period that includes today; these two figures are live.",
    "**Total Idle Chambers**: switched on with no test running. **Total Inactive Chambers**: switched off.",
    "Click either card to show only those chambers.",
])

h2("4.5 Report a month's utilisation")
steps([
    "Set **Duration** to Previous Month.",
    "**Overall Utilization** is the figure for the lab. Each chamber's % is on the left of its row.",
    "Click **Export Excel**. The **Chamber summary** sheet has one row per chamber; the **Test plans** sheet lists every test.",
])

h2("4.6 Look at one test type or product category")
steps([
    "Open **Test type** (or **Product category**), click **Clear**, then tick the values you want.",
    "The timeline, Total Active Tests, Overall Utilization, the suggestions and the export now count only those tests. Utilisation becomes the share of chamber time those tests used.",
    "Click **Reset** to go back to everything.",
])

h2("4.7 Look up a test")
steps([
    "Hover its bar for the name, chamber, status, part, product category, start, end and duration.",
    "Click the bar. The side panel adds supplier, quantities, inspector, reliability plan, and planned against actual dates.",
    "Click **View chamber workload** to see the rest of that chamber's period.",
])

h2("4.8 Look back at a past period")
steps([
    "Set **Duration** to a past preset such as Previous Month, or to Custom dates.",
    "**Overall Utilization** describes the whole period. **Total Active Tests** describes its last moment, and the card says so, for example *Total Active Tests · on 31 Oct*.",
    "**Idle** and **Inactive** show \"—\": chamber status is live, so there is none for an earlier moment.",
])

# ---------------------------------------------------------------- 5
h1("5. Reference")

h2("5.1 Choosing the period")
para("Everything on the page describes the range in **Duration**, apart from chamber status, which is always right now. Weeks run Monday to Sunday.")
figure("date-range", "The Duration picker: presets on the left, custom dates on the right (sample data).", width=Cm(11))
table(
    ["Preset", "Covers"],
    [
        ["Today, Yesterday", "That calendar day, 00:00 to 24:00"],
        ["Current Week, Previous Week", "Monday to Sunday"],
        ["Previous 7 Days", "The 7 full days before today"],
        ["Current Month, Previous Month", "That calendar month"],
        ["Previous 3 Months, Previous 12 Months", "Whole months before the current one"],
        ["Current Year, Previous Year", "January to December"],
    ],
    [7.0, 9.5],
)
para("**Custom range.** Open Duration, pick **Custom**, click a start day and an end day on the calendar (or type the dates and times), then click **Apply**. A range must be at least 1 hour and at most 14 months. An end time of 23:59 includes the whole of that day.")
para("**Time scale.** The **Daily / Weekly / Monthly** switch on the timeline sets how wide each column is; it never changes a figure. It is chosen for you (Daily up to 3 weeks, Weekly up to about 5 months, Monthly beyond) and resets when the range changes. Wide charts scroll sideways and open with today a third of the way in.")

h2("5.2 Filters")
para("Each filter takes any combination of values. Ticking all of them, or none, means **All**. Changes apply as you tick; there is no Apply button.")
figure("filter-open", "The Test status filter open (sample data).")
table(
    ["Filter", "Narrows to", "Choices"],
    [
        ["Chamber", "The ticked chambers; the others leave the timeline, the KPIs and the suggestions", "The 12 chambers, with a search box"],
        ["Test type", "Tests and suggested items of the ticked types", "The test types found in the loaded data"],
        ["Product category", "Tests and suggested items of the ticked categories", "The categories found in the loaded data"],
        ["Test status", "Tests in the ticked statuses", "Not Started, In Progress, Downtime, Cancelled, Completed"],
    ],
    [3.3, 7.0, 6.2],
)
para("The filter button tells you what is picked:")
bullets([
    "**All**: no limit.",
    "**Cancelled**: that one value only.",
    "**Downtime +1**: Downtime and one more. Hover the button for the full list.",
    "**All except Completed**: everything but one value.",
])
para("Inside a list, **Select all** and **Clear** work in one click. Test filters change which tests are drawn and counted; every chamber stays on the timeline even when none of its tests match. Chamber status describes the machine, so test filters never change it. **Reset** puts every filter back to All, the period back to Current Week, and clears a picked KPI card.")

h2("5.3 KPI cards")
figure("kpis", "The four KPI cards (sample data).", width=Cm(13))
para("Overall Utilization describes the whole period. Total Active Tests is a snapshot of the tests running now. Idle and Inactive describe the chambers themselves, right now, from each one's Runtime signal (5.4).")
table(
    ["Card", "What it counts", "Time it describes", "Clicking it"],
    [
        ["Overall Utilization", "Hours the chambers in view are in use ÷ hours they are in service, as a % (see 5.5)", "The whole period", "Scrolls down to the timeline"],
        ["Total Active Tests", "Tests that are In Progress or in Downtime", "Now", "Shows only those tests, on their chambers"],
        ["Total Idle Chambers", "Chambers switched on (Runtime signal 1) with no test In Progress or in Downtime", "Now; \"—\" for a period without today", "Shows only those chambers"],
        ["Total Inactive Chambers", "Chambers switched off (Runtime signal 0), whatever their tests", "Now; \"—\" for a period without today", "Shows only those chambers"],
    ],
    [3.4, 6.1, 3.0, 4.0],
)
para("Rules behind the cards:")
bullets([
    "**Cancelled tests never count** as active, and never as chamber use.",
    "**A test in Downtime counts as an active test.** It still holds its chamber.",
    "**Active Tests and Utilization follow every filter.** Idle and Inactive describe the machines, so test filters do not change them; the Chamber filter does.",
])

h3("Idle or Inactive? An example")
para("Looked at on Tuesday at 10:00:")
table(
    ["Chamber", "Runtime signal", "Tests running per the log", "Status"],
    [
        ["Chamber 01", "1", "THB In Progress", "**Running**"],
        ["Chamber 11", "1", "None", "**Idle**: switched on, nothing running"],
        ["Chamber 08", "0", "None", "**Inactive**: switched off"],
        ["Chamber 05", "0", "THB Test in Downtime", "**Inactive**; its THB Test still counts as an active test"],
    ],
    [2.8, 2.8, 4.4, 6.5],
)
para("Each chamber with a Runtime signal is exactly one of Running, Idle or Inactive. Active counts tests, not chambers, so a chamber running two tests adds 2.")

h3("Past and future periods")
para("For a period that has ended, Total Active Tests describes its **last moment**, and the card says so: *Total Active Tests · on 31 Oct*. For a period entirely in the future, it describes the first moment. Idle and Inactive show \"—\" for both, since chamber status exists only for now; hover the card for the reason.")

h3("Using a card as a filter")
figure("kpi-picked", "Total Idle Chambers picked: the timeline shows only the chamber switched on with nothing running (sample data).")
bullets([
    "Click a card to narrow the timeline and the Excel export to what it counts. The card gets a blue outline and an ×.",
    "One card at a time: clicking another switches to it; clicking the same card again shows everything.",
    "The four figures stay as they were, so you can still compare against the whole.",
    "The filter buttons do not change; the outline is the only sign a card is picked. **Reset** clears it.",
    "A card showing 00 or \"—\" cannot be clicked.",
])

h2("5.4 Chamber status")
para("Each chamber reports a **Runtime signal** (sensor D20): 1 while it runs, 0 when it is switched off. Together with LG's test logs it gives the chamber's status right now.")
table(
    ["Runtime signal", "Test In Progress or in Downtime in it now?", "Status", "Dot"],
    [
        ["1", "Yes", "**Running**", "Blue"],
        ["1", "No", "**Idle**: switched on, nothing loaded", "Green"],
        ["0", "Either", "**Inactive**: switched off, whatever the log says", "Grey"],
        ["None reported", "Either", "Unknown; counted in neither card", "Hollow"],
    ],
    [3.0, 5.0, 6.0, 2.5],
    fills={(0, 3): "DBEAFE", (1, 3): "D0FAE5", (2, 3): "F0EFEC"},
)
figure("chamber-column", "The chamber column: status dot, bulb, utilisation, runtime and readings, with the chamber status key in the legend (sample data).", width=Cm(13))
bullets([
    "The **dot** before each chamber name shows its status; hover it for the meaning and the tests running.",
    "The chamber's side panel shows the status under **Right now**. A switched-off chamber whose log still has a test running says so, for example *Switched off, though the log has THB Test in Downtime*.",
    "The latest Runtime value counts however long ago it was reported.",
    "Status is read when the page opens and on **Refresh**, with the temperature and humidity.",
])

h2("5.5 How utilisation is calculated")
para("Utilisation is the share of a chamber's calendar time that a test holds it, rounded to a whole percent.")
formula("Utilisation (%)  =  Occupied hours  ÷  In-service hours  ×  100")
para("**In-service hours** are the calendar hours in the period, 24 hours a day, counted from the day the chamber was added to IOsense. A 30-day month gives 720 hours.")
para("**Occupied hours** are the hours that a test matching the filters holds the chamber:")
table(
    ["Test status", "Hours counted"],
    [
        ["Completed", "Start to end"],
        ["In Progress", "Start to expected end"],
        ["Downtime", "Start to expected end; the test still holds the chamber"],
        ["Not Started", "Planned start to planned end"],
        ["Cancelled", "None"],
    ],
    [4.0, 12.5],
)
para("Two tests sharing a chamber at the same time count once, so a chamber never goes above 100%. A chamber with tests covering 540 of a month's 720 hours reads 75%.")
para("Points that change how the figure reads:")
bullets([
    "**Booked future hours count.** For Current Week or Current Month, hours already planned after today are included, so the figure is where the period ends up if the plan holds.",
    "**Overall Utilization pools the hours.** It is the occupied hours of all chambers in view divided by their in-service hours, not the average of the chamber percentages.",
    "**Test filters cut occupied hours only.** With Test type set to Reliability, the figure is the share of chamber time used by Reliability tests.",
    "**Machine downtime does not reduce in-service hours.** Whether it should is waiting on LG's decision.",
])

h2("5.6 The timeline")
para("Each chamber gets one row: its figures on the left and its tests as bars across the period on the right.")
figure("timeline", "The timeline, with the details of a running test shown on hover (sample data).")
h3("The chamber label (left)")
bullets([
    "**Status dot.** Blue Running, green Idle, grey Inactive (5.4).",
    "**Name and ↗.** Click the name for the chamber's side panel; the ↗ opens the chamber's own IOsense page in a new tab.",
    "**Bulb.** How many pending test items could go into the chamber now; it glows when one can run alongside the test already in it. Click it for the suggestions (5.8).",
    "**Utilisation.** The chamber's % for the period, a small bar, and *occupied / in-service hours*, for example 146 / 168 h.",
    "**Runtime and Downtime.** What the chamber reported to IOsense for the period, matching the Runtime and Downtime cards on its IOsense page. They load after the tests (\"Runtime & downtime · 5 of 12\" shows progress) and do not change utilisation.",
    "**Temperature and humidity.** The latest reading as *actual / set*, for example 85.0 / 85.0 °C. Hover it to see when it was taken.",
    "**No data for this range** or **Not in service yet**: the period falls outside what IOsense holds for that chamber, and its row is hatched.",
])
h3("The bars (right)")
bullets([
    "A bar runs from the test's start to its end (its expected end while it is running). Its colour is its status; see 5.7.",
    "On an In Progress bar, the darker part is the time already elapsed, up to the today line.",
    "The **dashed vertical line** is now. In the Daily view, weekends are shaded; columns outside the chosen period are shaded too.",
    "Tests that overlap in one chamber stack in lanes. Beyond 4 lanes, **+N more tests** expands the row and **Show less** folds it again.",
    "Cancelled tests are still drawn, in red, where they were booked, but they count nowhere.",
])
para("**Hover** a bar for the test's summary; **click** it for the full details. The column headings stay pinned while you scroll down, and a sideways scrollbar stays pinned at the bottom of the window.")

h2("5.7 Test statuses")
para("The status stored in LG's test logs often lags behind, so the dashboard works it out the way LG's own web app does: *Completed* and *Cancelled* are taken as stored, and otherwise the dates decide.")
table(
    ["Status", "Bar colour", "When a test has it"],
    [
        ["Not Started", "White, grey edge", "Its start is still ahead"],
        ["In Progress", "Blue", "It has started and its end is still ahead"],
        ["Downtime", "Amber", "The log says Downtime, and the test has started but not ended"],
        ["Cancelled", "Red", "The log says Cancelled"],
        ["Completed", "Green", "The log says Completed, or its end time has passed"],
    ],
    [3.3, 3.7, 9.5],
    fills={(0, 1): "FFFFFF", (1, 1): "DBEAFE", (2, 1): "FEF3C6", (3, 1): "FFE2E2", (4, 1): "D0FAE5"},
)
para("The end time is the log's end date, or the start plus the planned duration when the end date is missing. A log with no start date cannot be placed on the timeline, so it is left out and a yellow notice says how many were skipped.")

h2("5.8 Suggested tests")
para("The suggestions list the test items still Not Started in approved test plans created in the selected period, with the chambers LG's own suggestion engine proposes for each, worked out when the page loads.")
figure("suggestions", "The Suggested tests panel on Chamber 01, with two items that can run alongside its running test (sample data).", width=Cm(10))
h3("What is listed")
bullets([
    "Items with status **Not Started** from test plans **created** in the selected period. Plans carry no planned dates, so their creation date places them.",
    "**Plans awaiting approval are left out**: they cannot be tested yet.",
    "All seven product categories: WashingMachine, Water Purifier, Ceiling Fan, Microwave, Air Conditioner, Refrigerator and Others. The Product category and Test type filters narrow the list.",
    "The plans waiting longest come first.",
])
h3("How a chamber can take an item")
table(
    ["LG's word", "Meaning", "Shown as"],
    [
        ["Clubbing", "An identical test is already running there; the item can run alongside it", "\"Clubbing · runs alongside the running test\", violet"],
        ["Idle", "No test is running there; the item can start now", "\"Ready to start\", green"],
        ["Busy", "It runs a different test; free from a given time", "\"Busy to 24 Nov\" on the chamber's tile"],
    ],
    [2.8, 7.2, 6.5],
)
h3("The panel")
bullets([
    "**Three figures**: pending items, how many can club with a running test, and chambers free now (with how many of those are switched off).",
    "**Twelve chamber tiles**, each with LG's state and the number of items it could take now. Pick one to see its lists.",
    "**The chamber summary**: what it runs and until when, or that it is free.",
    "**Item cards**: name, plan and plan ID, category, type, samples, days waiting, the test it would run alongside, part and supplier, the test condition (click to open), and the other chambers it could go into now.",
    "**Switched-off chambers** carry a power icon on their tile, a line in their summary and \"(off)\" after their name: LG may still suggest them.",
])
para("The bulb on a chamber's row opens the panel on that chamber; **Suggestions** in the header opens it on the first chamber with clubbing, or else the first free one.")

h2("5.9 Side panels")
para("Click a chamber's name or a test bar to open its panel on the right. Close it with the × or the Esc key.")
figures_side_by_side([
    ("chamber-panel", "Chamber panel (sample data)."),
    ("test-panel", "Test panel (sample data)."),
])
h3("Chamber panel")
table(
    ["Part", "Shows"],
    [
        ["Right now", "Status (Running, Idle or Inactive) and the tests running, time remaining, next available, next booking, temperature and humidity (actual / set) and when they were read"],
        ["This period", "Utilisation, occupied hours and idle hours; a bar of used, booked (striped) and unused time; Runtime and Downtime from IOsense"],
        ["Across the period", "One small cell per hour, day or week, darker blue when busier, striped when still ahead. Click a cell for that slot alone; **View whole period** goes back"],
        ["Tests (N)", "The chamber's tests in the period; click one for its details"],
        ["Open Chamber … ↗", "The chamber's own IOsense page, in a new tab"],
    ],
    [4.8, 11.7],
)
h3("Test panel")
para("The test's status and type and, for a running test, the time elapsed and remaining. Under **Part**: product category, part name and number, supplier, quantity tested and rejected, inspector and reliability plan. Under **Schedule**: planned start and end, actual start, actual or expected end, planned and actual duration. **View chamber workload** opens the chamber's panel.")

h2("5.10 Excel export")
para("**Export Excel** downloads the view on screen: it follows the period, the filters and any picked KPI card. The file is named after the period, for example *chamber-test-plans_20261116-20261122.xlsx*.")
table(
    ["Sheet", "Contents"],
    [
        ["Test plans", "One row per test: chamber, test ID, name, type, product category, part name and number, supplier, quantity tested and rejected, status, planned start and end, actual start, actual or expected end, duration, inspector, reliability plan"],
        ["Chamber summary", "The period, when the file was made, the filters and the formula; then one row per chamber: tests, utilisation %, occupied hours, available (unused) hours, runtime, downtime and in-service hours"],
    ],
    [3.5, 13.0],
)

# ---------------------------------------------------------------- 6
h1("6. Common questions")
qa("I clicked a KPI card and the four figures did not change.",
   "That is by design. The figures count what the filters select; a picked card narrows only the timeline and the export, so you can still compare against the whole.")
qa("A KPI card is greyed out.", "It counts 00, or it shows \"—\" because the period does not include today (Idle and Inactive are live only).")
qa("Idle and Inactive show \"—\".", "Chamber status comes from each chamber's live Runtime signal; there is none for an earlier moment. Pick a period that includes today.")
qa("A chamber is Inactive although its log has a test In Progress.",
   "Its Runtime signal is 0: the machine is switched off. The test may be paused or the log not yet updated; the chamber's panel names the tests the log has.")
qa("A chamber with a power icon is listed as free in Suggestions.",
   "LG suggests it because no test is running there; the dashboard marks it because its Runtime signal is 0. Switch it on before loading a test.")
qa("A test plan is missing from Suggestions.",
   "Only approved plans created in the selected period, with items still Not Started, appear. Choose a longer period, or check the plan's approval.")
qa("Total Active Tests says \"on 31 Oct\".", "The period has ended, so the card describes its last moment instead of now.")
qa("Current Month utilisation is higher than what has run so far.",
   "Hours booked later in the month count too; the figure is where the month ends up if the plan holds.")
qa("LG's log says Not Started, but the dashboard says Completed.",
   "The test's end time has passed. Stored labels often lag, so the dates decide, as on LG's own pages.")
qa("Runtime and Downtime do not match utilisation.",
   "They come from different places. Utilisation comes from the test logs; Runtime and Downtime are what the chamber itself reported to IOsense. Neither changes the other.")
qa("A chamber row says \"Not in service yet\".",
   "The period is before the chamber was added to IOsense, so there is nothing to measure.")
qa("A colleague opened the link I sent and saw \"Open this dashboard from IOsense\".",
   "A link does not carry your sign-in. They need to open the dashboard from IOsense, then choose the same period and filters.")
qa("The figures changed after I clicked Refresh.",
   "Refresh reloads the data and moves \"now\" to the current minute, so tests that started or ended since you opened the page change status.")

# ---------------------------------------------------------------- 7
h1("7. Data source and refresh")
para("All figures come live from LG's IOsense server. The dashboard only reads data; it never changes anything in IOsense.")
table(
    ["What", "Where it comes from"],
    [
        ["Tests, their dates and statuses", "LG's test logs in IOsense, the same records LG's own web app uses"],
        ["Chamber status", "Each chamber's Runtime signal (D20): 1 running, 0 switched off"],
        ["Suggested tests", "LG's reliability test plans, per product category, with the chambers LG suggests for each item"],
        ["Runtime and Downtime", "Each chamber's totals for the period, as on its IOsense page"],
        ["Temperature and humidity", "Each chamber's latest reading"],
    ],
    [5.5, 11.0],
)
bullets([
    "**Loading.** Tests and suggestions load when the page opens and whenever the period changes; chamber status, temperature and humidity when it opens. Nothing refreshes by itself; **Refresh** reloads everything and moves \"now\" to the current minute.",
    "**Runtime and Downtime take longer.** IOsense works them out on request, so they arrive chamber by chamber after the tests. Figures for days already past are kept in your browser for up to 30 days and load instantly next time.",
    "**Times** are shown in the browser's local time (IST in the lab).",
])

# ---------------------------------------------------------------- 8
h1("8. Glossary")
table(
    ["Term", "Meaning"],
    [
        ["Period", "The date range chosen in Duration. Every figure except chamber status describes it."],
        ["In-service hours", "Calendar hours in the period, 24 a day, from when the chamber was added to IOsense"],
        ["Occupied hours", "Hours a test holds the chamber; overlapping tests count once"],
        ["Utilisation", "Occupied hours ÷ in-service hours × 100"],
        ["Active test", "A test In Progress or in Downtime at the moment the card describes"],
        ["Runtime signal (D20)", "A chamber's own on/off signal: 1 while it runs, 0 when it is switched off"],
        ["Running chamber", "Runtime signal 1 and a test In Progress or in Downtime in it"],
        ["Idle chamber", "Runtime signal 1 and no test running: switched on, nothing loaded"],
        ["Inactive chamber", "Runtime signal 0: switched off, whatever its tests"],
        ["Downtime (test status)", "A started test marked Downtime in LG's log. It still holds its chamber."],
        ["Runtime / Downtime (chamber hours)", "The running and stopped hours the chamber reported to IOsense for the period. Shown for information; they do not change utilisation."],
        ["Pending test item", "An item of an approved test plan that is still Not Started"],
        ["Clubbing", "Running a pending item alongside the identical test already running in a chamber"],
        ["Time scale", "The width of one timeline column: Daily, Weekly or Monthly"],
    ],
    [5.0, 11.5],
)

OUT.parent.mkdir(parents=True, exist_ok=True)
doc.save(OUT)
print("saved", OUT)
