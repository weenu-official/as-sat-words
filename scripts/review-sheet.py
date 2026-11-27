# Builds the owner's review spreadsheet for drafted word content.
# Usage: python scripts/review-sheet.py <final.json> <workflow-output.json> <out.xlsx>
import json, sys
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

final = json.load(open(sys.argv[1], encoding="utf8"))
res = json.load(open(sys.argv[2], encoding="utf8"))["result"]
grades = {w["id"]: w for r in res for w in r["grade"]["words"]}
fixed = {}
for r in res:
    for x in r.get("fixed") or []:
        fixed.setdefault(x.split(" ")[0], []).append(x)

wb = Workbook()
head = Font(bold=True, color="FFFFFF"); fill = PatternFill("solid", fgColor="1B2556"); wrap = Alignment(wrap_text=True, vertical="top")
def sheet(ws, cols, widths):
    ws.append(cols)
    for i, c in enumerate(ws[1]): c.font = head; c.fill = fill; ws.column_dimensions[c.column_letter].width = widths[i]
    ws.freeze_panes = "A2"
ok = DataValidation(type="list", formula1='"OK,Fix"', allow_blank=True)

ws = wb.active; ws.title = "Words"
sheet(ws, ["Word", "Definition", "Roots", "Synonyms", "Antonyms", "Grader: definition (1-5)", "Your check (OK/Fix)", "Your comment"], [16, 44, 34, 30, 22, 12, 12, 40])
ws.add_data_validation(ok)
for w in final:
    g = grades.get(w["id"], {})
    ws.append([w["id"], " / ".join(f'{s["pos"]}. {s["def"]}' for s in w["senses"]), ", ".join(f'{r["part"]} ({r["meaning"]})' for r in w["roots"]),
               " / ".join(", ".join(s.get("synonyms", [])) or "–" for s in w["senses"]), " / ".join(", ".join(s.get("antonyms", [])) or "–" for s in w["senses"]), g.get("defScore"), "", ""])
    ok.add(f"G{ws.max_row}")

ws2 = wb.create_sheet("Examples")
sheet(ws2, ["Word", "#", "Field", "Example sentence", "Form", "Sense", "Clue", "Natural", "Fact", "Rewritten after grading?", "Your check (OK/Fix)", "Your comment"], [14, 4, 14, 70, 13, 7, 7, 8, 7, 12, 12, 36])
ok2 = DataValidation(type="list", formula1='"OK,Fix"', allow_blank=True); ws2.add_data_validation(ok2)
for w in final:
    g = {e["i"]: e for e in grades.get(w["id"], {}).get("examples", [])}
    fx = fixed.get(w["id"], [])
    for i, x in enumerate(w["examples"]):
        e = g.get(i, {})
        re_ = "Yes" if any(f"example {i} " in f for f in fx) else ""
        ws2.append([w["id"], i + 1, x["field"], x["text"], x["form"], e.get("sense"), e.get("clue"), e.get("natural"), e.get("fact"), re_, "", ""])
        ok2.add(f"K{ws2.max_row}")
for row in ws2.iter_rows(min_row=2):
    for c in row: c.alignment = wrap

ws3 = wb.create_sheet("Context questions")
sheet(ws3, ["Word", "Passage", "A", "B", "C", "D", "Answer", "Why", "Your check (OK/Fix)", "Your comment"], [14, 70, 14, 14, 14, 14, 10, 50, 12, 36])
ok3 = DataValidation(type="list", formula1='"OK,Fix"', allow_blank=True); ws3.add_data_validation(ok3)
for w in final:
    c = w["context"]; o = c["options"]
    ws3.append([w["id"], c["text"], *o, "ABCD"[c["answer"]] + ": " + o[c["answer"]], c["why"], "", ""])
    ok3.add(f"I{ws3.max_row}")
for wsx in (ws, ws3):
    for row in wsx.iter_rows(min_row=2):
        for c in row: c.alignment = wrap

ws4 = wb.create_sheet("How to review")
for line in ["How to review (about 20-30 minutes for 10 words)",
             "1. Words: is each definition easy for a high school student and correct? Are roots, synonyms and antonyms right?",
             "2. Examples: read each sentence. Does it sound natural, and could a student guess the meaning from it?",
             "3. Context questions: is there exactly one best answer?",
             "Mark OK or Fix in the 'Your check' column (a dropdown). For Fix, write what feels wrong in 'Your comment'; Claude rewrites it.",
             "Grader scores: 5 = publishable as is. Items scored below 4 or with a fact problem were already rewritten (marked 'Yes')."]:
    ws4.append([line])
ws4.column_dimensions["A"].width = 120
wb.move_sheet("How to review", offset=-3)
wb.save(sys.argv[3]); print("saved", sys.argv[3])
