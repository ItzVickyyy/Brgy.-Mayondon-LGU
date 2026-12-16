import { type PaperSize, paperDimensions } from "./paperSizes"

/**
 * Print overlay templates (one per pre-printed form). Data only, no rendering.
 *
 * Units are PostScript points (1/72 in) from the TOP-LEFT of the page (Short = Letter, 612 x 792; see paperSizes.ts),
 * measured on the page images in public/assets/print-forms (made from the barangay's Word forms, kept offline, by scripts/build-print-forms.py; page 1 unless
 * `page` says otherwise). They are a first estimate: Word and LibreOffice lay out slightly
 * differently, so every template must be calibrated on real paper (docs/02 section 6).
 * `y` is the top of the text line, `x` the left edge (or the centre for `align: "center"`).
 * Rules from docs/02 section 3: typed values only, no labels, no signatures, no thumbmark area.
 */
export type PrintFieldBox = {
  key: string // value key supplied by the print data builder
  x: number
  y: number
  w?: number // max width; text shrinks to fit when set
  align?: "left" | "center"
  size?: number // font size in pt, default 11
  page?: number // 0-based page of a multi-page template, default 0
  font?: "value" | "label" | "note" | "form" | "formRegular" // "formRegular" = Verdana regular, for the Jobseeker Oath witness designation and Date (patch 349); "form" = Verdana Bold (the First-Time Jobseeker Word file is all Verdana); "label" = Arial Narrow bold; "note" = Arial regular 10 pt (the Addressed-to line); default "value" (Cambria Bold)
  color?: string // text colour, default black (the loan note of the Clearance is red in the xls)
  prefix?: string // words printed before a non-empty value, for a row the barangay's form leaves unlabelled
  dyKey?: string // value key holding a number of points added to `y` (the Residency lines under the body follow its length, patch 366)
  justifyKey?: string // value key that reads "1" when the line is stretched to the full width `w` (minus its `dxKey` indent) by widening the spaces, like the justified text of the Word file; the last line of a paragraph stays left aligned (patch 369)
  runsKey?: string // value key holding the JSON runs of the line when part of it is bold (the Residency name and purpose, patch 370)
  dxKey?: string // value key holding a number of points added to `x` (the 36 pt first-line indent of a Residency paragraph, patch 368; not an em space, because values are trimmed)
  sheet?: "form" | "paper" // only on a template with `paperSheets`: "form" = prints when the sheet goes on its own form image, "paper" = prints when the sheet goes on the barangay's pre-printed paper ("Data only"); no value = both (patch 373)
}
export type PrintMarkBox = {
  key: string
  when: string
  x: number
  y: number
  page?: number
} // "X" centred on x,y when value === when
export type PrintPhotoBox = {
  x: number
  y: number
  w: number
  h: number
  page?: number
}
/** The "DOCUMENTARY STAMP TAX PAID" box of the barangay's clearances (Clearance Issuing.xls): a ruled box with the title and three lines, always printed. */
export type PrintStampBox = {
  x: number
  y: number
  w: number
  h: number
  page?: number
  /** Look of the box when it is not the Clearance one (patch 369: the Residency box of the Word print). Every field is optional; the defaults are the Clearance look. */
  fontPt?: number // text size, default 8
  linePt?: number // row pitch, default 11.5
  padPt?: number // space above the title row, default 4
  padXPt?: number // space left of the labels, default 4
  valueDx?: number // left edge of the value column from the box's left edge, default 84
  rules?: boolean // a thin rule under each value, as on the Residency sample (default false)
  valueBold?: boolean // values in bold, default true
  colonGap?: boolean // "Official Receipt No. :" with a space before the colon, default false
}
/**
 * "Form and data" (patch 494): where the values go on the barangay's blank form IMAGE. Every other template number above is for "Data only", i.e. the barangay's pre-printed paper, whose labels sit
 * 5 to 21 pt away from the labels of the image (patch 360 saw it on the Clearance), so the same numbers cannot serve both. Only what differs is listed; a field, mark, stamp or photo left out keeps its "Data only" place.
 * Measured on the page images (200 dpi, label baselines found from the ink): a value's baseline sits on the baseline of its label (the Date value 2.5 pt above the Date rule; the Assistance blanks 1.5 pt above their line),
 * and `y` is that baseline minus the line box offset (6.6 pt + 0.364 x size for Cambria Bold, 0.3465 x size for the Arial label and note fonts, at the 13.2 pt line box). Used only where a form image is drawn
 * (`layoutOverlay(..., formFit)`); "Data only" never reads it.
 */
export type PrintFormFit = {
  fields?: Record<
    string,
    Partial<Pick<PrintFieldBox, "x" | "y" | "w" | "size" | "align">>
  >
  marks?: Record<string, { x: number; y: number }> // key: `${mark key}:${when}`
  stamp?: Partial<Pick<PrintStampBox, "x" | "y" | "w" | "h">>
  photo?: Partial<Pick<PrintPhotoBox, "x" | "y" | "w" | "h">>
}
export type PrintTemplate = {
  id: PrintTemplateId
  documentCode: string
  paperSize: PaperSize
  paper: { widthPt: number; heightPt: number }
  /** True for a form that is not pre-printed stock (Residency, First-Time Jobseeker): it always prints with the blank form image, never as values only. */
  blankStock?: boolean
  /** Residency (patch 372): it always prints its form image (letterhead, labels, footer); when "Data only" is chosen the signatory is left off, because the paper the barangay uses already carries the signature and name. */
  unsignedDataOnly?: boolean
  /** Sheets (0-based) of a multi-sheet form that the barangay has pre-printed AND signed (First-Time Jobseeker Certification, patch 373). In "Data only" those sheets print the values alone at the `sheet: "paper"` positions, without a signatory, while every other sheet still prints on its form image; "Form and data" prints all sheets on their images. */
  paperSheets?: number[]
  /** Number of sheets the person may choose from when printing (First-Time Jobseeker: 3). */
  sheetCount?: number
  fields: PrintFieldBox[]
  marks?: PrintMarkBox[]
  photo?: PrintPhotoBox
  stamp?: PrintStampBox
  /** Positions for "Form and data" (on the form image). Left out: the form image uses the "Data only" positions. */
  formFit?: PrintFormFit
}
export type PrintTemplateId =
  | "clearance"
  | "franchise"
  | "utility"
  | "indigency"
  | "assistance"
  | "residency"
  | "jobseeker"

// A template is Short (Letter) unless it says `paperSize: "long"` (First-Time Jobseeker, 8.5 x 13 in).
const paper = {
  widthPt: paperDimensions.short.widthPt,
  heightPt: paperDimensions.short.heightPt,
}
const longPaper = {
  widthPt: paperDimensions.long.widthPt,
  heightPt: paperDimensions.long.heightPt,
}
// The Residency body is typed text (patch 368, measured on the Word print): Verdana 12 pt, a line every 16.77 pt (12 pt x 1.15), the centre of line k at y 275.2 + 16.77 k, so the template `y` (line box 13.2, centre = y + 6.6) of line 0 is 268.6. The first line of every paragraph is indented 36 pt (`bodyDx<k>` through `dxKey`, set by `buildPrintData`). 15 lines are the most that fit above the signature name (capped at line 18) and the footer rows.
export const RESIDENCY_BODY_TOP = 268.6
export const RESIDENCY_BODY_PITCH = 16.77
/** The signature name is never lower than this line (centre about y 577), so it stays above the footer rows (label tops 601.3). */
export const RESIDENCY_SIGNATORY_MAX_LINE = 18
export const RESIDENCY_BODY_FIELD_LINES = 15
const residencyBodyLines = (): PrintFieldBox[] =>
  Array.from({ length: RESIDENCY_BODY_FIELD_LINES }, (_, line) => ({
    key: `bodyLine${line + 1}`,
    x: 72,
    y: RESIDENCY_BODY_TOP + line * RESIDENCY_BODY_PITCH,
    w: 468,
    size: 12,
    font: "formRegular" as const,
    dxKey: `bodyDx${line + 1}`,
    justifyKey: `bodyJustify${line + 1}`,
    runsKey: `bodyRuns${line + 1}`,
  }))
// Three lines for a complete address on the Jobseeker applicant sheet: the first starts after the label, the others use the ruled lines below it.
const addressLines = (): PrintFieldBox[] => [
  { key: "addressLine1", x: 210, y: 263.2, w: 255, size: 11 },
  { key: "addressLine2", x: 74, y: 290.4, w: 358, size: 11 },
  { key: "addressLine3", x: 74, y: 317.6, w: 358, size: 11 },
]
// Verdana Bold has descenders that a value sitting exactly on its rule would run into; every Jobseeker value is lifted this far (pt) off the rule (patch 344).
const JOBSEEKER_LIFT = 1.5
export const printTemplates: Record<PrintTemplateId, PrintTemplate> = {
  clearance: {
    id: "clearance",
    documentCode: "BARANGAY_CLEARANCE",
    paperSize: "short",
    paper,
    formFit: {
      fields: {
        date: { x: 490.3, y: 206.4 },
        name: { y: 307.5 },
        address: { y: 323.8 },
        age: { y: 339.5 },
        birthdate: { y: 355.2 },
        birthplace: { y: 371.2 },
        civilStatus: { y: 386.8 },
        purpose: { y: 418.5 },
        purposeNote: { y: 433.5 },
        remarks: { y: 449.1 },
        idType: { x: 290, y: 608.8 },
        idNumber: { x: 290, y: 623.5 },
        idPlace: { x: 290, y: 637.5 },
        idDate: { x: 290, y: 651.8 },
        orNumber: { x: 290, y: 667.1 },
      },
      stamp: { y: 617.6 }, // beside the five CTC rows (label rows 612-677), clear of DRY SEAL (bottom 581)
      photo: { x: 402.8, y: 325.4, w: 80.7, h: 77.9 }, // inside the image's PHOTO frame (x 400.7-485.6, y 323.3-405.4)
    },
    // Patch 360: positions follow a photo of a real test print on the pre-printed paper (2026-12-01, measured at 4.13 px/pt): every value baseline was moved onto the
    // baseline of its pre-printed label. Patch 357 had used the xls print preview, whose row pitch (14.5 pt) is tighter than the paper's (15.75 pt), so the values sat
    // 31-37 pt too low. The paper itself does NOT match clearance-0.png (labels about 4.5 pt higher at the top, 21.5 pt lower at the CTC block), so that image is no
    // guide. Paper label baselines: NAME 313.6, ADDRESS 329.3, AGE 345.1, BIRTHDATE 360.9, BIRTHPLACE 376.6, CIVIL STATUS 392.3, PURPOSE 423.8, REMARKS 455.6; CTC block 640.4,
    // 654.4, 669.1, 683.7, 697.9; date rule y 211, x 402-574.6. This printer lands every line about 3.7 pt (boxes 3.3 pt) below its `y`, already included: `y` = label baseline
    // - 3.7 - 0.873 x size. Sizes are the xls sizes x 0.95 (Cambria 12 -> 11.4).
    fields: [
      { key: "date", x: 490, y: 193.4, w: 200, align: "center", size: 11.4 }, // centred on the paper's Date rule (x 402-574.6), baseline just above it
      { key: "name", x: 153, y: 299.9, w: 235, size: 11.4 },
      { key: "address", x: 153, y: 316.4, w: 235, size: 10.5 },
      { key: "age", x: 153.8, y: 331.4, size: 11.4 },
      { key: "birthdate", x: 153.8, y: 347.3, size: 11.4 },
      { key: "birthplace", x: 153, y: 363, w: 235, size: 11.4 },
      { key: "civilStatus", x: 153, y: 378.6, size: 11.4 },
      { key: "purpose", x: 153, y: 410.9, w: 255, size: 10.5 },
      // The note is Arial Narrow bold 14 pt in red (FF0000) as in the xls; it sits midway between the PURPOSE and REMARKS rows (baseline 439.7), REMARKS Cambria bold 14 pt.
      {
        key: "purposeNote",
        x: 153.8,
        y: 424.4,
        w: 320,
        size: 13.3,
        font: "label",
        color: "#ff0000",
      },
      { key: "remarks", x: 154.7, y: 440.3, w: 320, size: 13.3 },
      // Bottom block: five lines centred on x 284.6 (CTC, number, place, date, OR no.) on the paper's five label rows; the stamp box starts at x 362.8.
      // The xls number is Arial 11 and the OR no. Arial 10 bold; the field fonts offer no Arial bold, so they print in Cambria Bold.
      {
        key: "idType",
        x: 284.6,
        y: 626.6,
        w: 150,
        align: "center",
        size: 11.4,
      },
      {
        key: "idNumber",
        x: 284.6,
        y: 641.4,
        w: 150,
        align: "center",
        size: 10.5,
      },
      {
        key: "idPlace",
        x: 284.6,
        y: 655.3,
        w: 150,
        align: "center",
        size: 11.4,
      },
      { key: "idDate", x: 284.6, y: 670, w: 150, align: "center", size: 11.4 },
      {
        key: "orNumber",
        x: 284.6,
        y: 684.8,
        w: 150,
        align: "center",
        size: 9.5,
      },
    ],
    // Four lines (title, OR no., date, Certified by) need 4 + 4 x 11.5 + 4 = 54 pt; the xls ink height (43.4) cut through "Certified by:".
    stamp: { x: 362.8, y: 625.8, w: 153, h: 54 },
    // The paper's PHOTO frame is x 399.4-483.6, y 316-397 on the sheet; the photo sits inside it with a 1.2 pt margin (same 1.04 ratio as before).
    photo: { x: 401.6, y: 314.2, w: 79.8, h: 76.8 },
  },
  franchise: {
    id: "franchise",
    documentCode: "FRANCHISE_CLEARANCE",
    paperSize: "short",
    paper,
    formFit: {
      fields: {
        date: { x: 490.3, y: 214.1 },
        name: { y: 332.9 },
        address: { y: 352.3 },
        association: { y: 371.9 },
        make: { y: 407.3 },
        bodyType: { y: 426.6 },
        motorNumber: { y: 445.9 },
        color: { y: 465.6 },
        plateNumber: { y: 484.9 },
        idNumber: { y: 630.5 },
        idPlace: { y: 645.8 },
        idDate: { y: 661.8 },
        orNumber: { y: 677.1 },
      },
      stamp: { y: 630 }, // beside the four CTC rows (label rows 634-688), under DRY SEAL (bottom 622)
    },
    // Patch 359: positions follow where Excel prints the barangay's own Clearance Issuing.xls (sheet FRANCHISE: Letter, 92 %, margins L 1.78 cm, T 2.4 cm) on the
    // pre-printed paper, as patch 357 did for the Clearance. MODELLED from the sheet's row heights and column widths with the constants fitted on the Clearance
    // (rows x 0.965 of the print scale, columns x scale/95, bottom of the row minus 0.5 pt; docs/02 section 4.1), NOT read from a print preview: confirm on paper and
    // fine-tune per line (Printing setup). `y` = baseline - 0.873 x size; sizes are the xls sizes x 0.92 (Cambria 12 -> 11). The page image franchise-0.png comes
    // from the Word form and does NOT match this paper, so it is no guide for these values. The date is centred 50 pt left of the xls right edge (x 523.8)
    // because fields have no right align; the idNumber to orNumber rows are the xls CTC, place, date and OR lines.
    // Patch 361: y moved down 16.5-25 pt (date 56 pt, x 483) after the 2026-12-01 paper test of 359 (photo of the print against the pre-printed labels, +/- 1-2 pt; stamp box lined up, unchanged).
    // Measured deltas, not the model: 359 put the rows too high and about 7 % too tight at 92 %. Date x is centred on the form's Date line (x 482.7).
    fields: [
      { key: "date", x: 483, y: 247.1, w: 200, align: "center", size: 11 },
      { key: "name", x: 219, y: 343.8, w: 300, size: 11 },
      { key: "address", x: 219, y: 359.8, w: 300, size: 11 },
      { key: "association", x: 219, y: 376.1, w: 300, size: 11 },
      { key: "make", x: 219, y: 407.3, size: 11 },
      { key: "bodyType", x: 219, y: 422.8, size: 11 },
      { key: "motorNumber", x: 219, y: 437.7, size: 11 },
      { key: "color", x: 219, y: 453.7, size: 11 },
      { key: "plateNumber", x: 219, y: 468.7, size: 11 },
      { key: "idNumber", x: 219, y: 669.7, w: 135, size: 11 }, // width stops before the stamp box (x 359.8)
      { key: "idPlace", x: 219, y: 683.2, w: 135, size: 11 },
      { key: "idDate", x: 219, y: 695.7, w: 135, size: 11 },
      { key: "orNumber", x: 219, y: 709.2, w: 135, size: 11 },
    ],
    stamp: { x: 359.8, y: 629.5, w: 167.8, h: 67.3 }, // the xls reserves the merged cells G47:I51 for it (no ink to measure)
  },
  utility: {
    id: "utility",
    documentCode: "UTILITY_CLEARANCE",
    paperSize: "short",
    paper,
    formFit: {
      fields: {
        date: { x: 490.3, y: 237.7 },
        name: { y: 373.5 },
        address: { y: 393.2 },
        location: { y: 451.2 },
        idNumber: { y: 629.4 },
        idPlace: { y: 645.4 },
        idDate: { y: 660.7 },
        orNumber: { y: 676.4 },
      },
      stamp: { y: 633.5 }, // beside the four CTC rows (label rows 633-687)
      // Centres of the image's own check squares.
      marks: {
        "electric:yes": { x: 216.7, y: 344.9 },
        "water:yes": { x: 330.1, y: 344.9 },
        "connectionType:New": { x: 221.4, y: 418.5 },
        "connectionType:Reconnection": { x: 330.1, y: 416.2 },
        "classification:Residential": { x: 221.4, y: 434.9 },
        "classification:Commercial": { x: 330.1, y: 434.9 },
      },
    },
    // Patch 359: positions follow the sheet MERALCO of Clearance Issuing.xls (Letter, 95 %, margins L 1.9 cm, T 0.64 cm) on the pre-printed paper; modelled from its
    // row heights and column widths, not read from a print preview (see the franchise note). Sizes are the xls sizes x 0.95 (Cambria 12 -> 11.4).
    // Patch 362: moved after the 2026-12-01 paper test of 359 (photo against the pre-printed labels, +/- 2 pt): name and address 24 pt, location 16.4, CTC rows 15-18, date 41.9 pt down (x 484),
    // marks moved to the centres of the pre-printed squares. Only Water, New and Residential were seen printed; Electric, Reconnection and Commercial follow the same squares (unconfirmed).
    fields: [
      { key: "date", x: 484, y: 264.7, w: 200, align: "center", size: 11.4 }, // centred on the form's Date line (x 483.9)
      { key: "name", x: 212.2, y: 378.2, w: 290, size: 11.4 },
      { key: "address", x: 212.2, y: 393, w: 290, size: 11.4 },
      { key: "location", x: 212.2, y: 454.5, w: 290, size: 11.4 },
      { key: "idNumber", x: 223.5, y: 668.5, w: 100, size: 11.4 }, // width stops before the stamp box (x 327)
      { key: "idPlace", x: 223.5, y: 681.3, w: 100, size: 11.4 },
      { key: "idDate", x: 223.5, y: 694.5, w: 100, size: 11.4 },
      { key: "orNumber", x: 223.5, y: 708.6, w: 100, size: 11.4 },
    ],
    stamp: { x: 327, y: 650.8, w: 183, h: 52.9 }, // the xls reserves the merged cells H46:H49 for it (no ink to measure)
    // Centres of the X the office types into the pre-printed squares in the xls (cells D17/G17, D25/G25, D26/G26 with their own alignment). A mark is printed only in the chosen square.
    // Lowest-confidence part of patch 359: the xls types the right-hand X at three slightly different x, so check each square on paper.
    marks: [
      { key: "electric", when: "yes", x: 219.1, y: 357.8 },
      { key: "water", when: "yes", x: 328, y: 357.8 },
      { key: "connectionType", when: "New", x: 219.1, y: 430.6 },
      { key: "connectionType", when: "Reconnection", x: 328, y: 430.6 },
      { key: "classification", when: "Residential", x: 219.1, y: 447.7 },
      { key: "classification", when: "Commercial", x: 328, y: 446.3 },
    ],
  },
  indigency: {
    id: "indigency",
    documentCode: "INDIGENCY",
    paperSize: "short",
    paper,
    formFit: {
      fields: {
        date: { x: 490.3, y: 224.8 },
        name: { y: 343.6 },
        address: { y: 363.3 },
        age: { y: 382.6 },
        // The image has no SECTOR row: the app writes it on the next row of the NAME, ADDRESS, AGE pitch (19.5 pt).
        sectorLabel: { x: 51, y: 401.6 },
        sectorColon: { y: 401.6 },
        sector: { y: 402.1 },
        purpose: { y: 479.9 },
        // The box ends 23.5 pt under the PURPOSE baseline, so both lines under it are 9.5 pt on a 10.2 pt pitch.
        addressedTo: { y: 490.5, size: 9.5 },
        requestedBy: { y: 500.5, size: 9.5 },
      },
    },
    // Patch 359: positions follow the sheet INDIGENCY of Clearance Issuing.xls (Letter, 85 %, margins L 1.78 cm, T 3.86 cm) on the pre-printed paper; modelled from its
    // row heights and column widths, not read from a print preview (see the franchise note). Sizes are the xls sizes x 0.85 (Cambria 12 -> 10.2, Arial 10 -> 8.5).
    // Patch 363: moved after the 2026-12-01 paper test of 359 (photo against the pre-printed labels, +/- 2 pt): name 16.3 pt down, address and age 19.5, purpose and addressedTo 14.9, date 3.7 up and 7.5 left.
    // The sector row is not pre-printed, so its 17 pt shift is interpolated between age and purpose (unconfirmed: check where the office wants it).
    // Patch 376 (font sizes only, from the 2026-12-02 paper print): the sector label and colon 9.35 -> 12 pt (the pre-printed NAME, ADDRESS, AGE and PURPOSE labels measure Arial Narrow bold 12), and the sector, purpose and addressedTo values 8.5 -> 10.2 pt (the size of name, address and age). `y` was lowered by 0.9 (label, colon) and 0.6 pt (values) only so that every baseline stays where the print had it.
    fields: [
      { key: "date", x: 491, y: 210.8, w: 200, align: "center", size: 10.2 }, // centred on the form's Date line
      { key: "name", x: 139.8, y: 314.5, w: 390, size: 10.2 },
      { key: "address", x: 139.8, y: 330.6, w: 390, size: 10.2 },
      { key: "age", x: 139.8, y: 346, size: 10.2 },
      // "SECTOR :" is NOT pre-printed (docs/02 section 4): the print builder supplies `sectorLabel` and `sectorColon` (label font) and `sector` (value font). In the xls the label sits in A29 (Arial 11 bold), the value in D29 (Arial 10 bold).
      { key: "sectorLabel", x: 51.9, y: 387.0, font: "label", size: 12 },
      { key: "sectorColon", x: 122.9, y: 387.0, font: "label", size: 12 },
      { key: "sector", x: 139.8, y: 388.1, w: 390, size: 10.2 },
      { key: "purpose", x: 139.8, y: 424.7, w: 390, size: 10.2 },
      {
        key: "addressedTo",
        prefix: "Addressed to the office of ",
        font: "note",
        size: 10.2,
        x: 139.8,
        y: 437.7,
        w: 390,
      },
      // One line under "Addressed to". Not pre-printed, so the app writes the label too. Not yet measured on paper.
      {
        key: "requestedBy",
        prefix: "Requested by: ",
        font: "note",
        size: 10.2,
        x: 139.8,
        y: 451.7,
        w: 390,
      },
    ],
  },
  // Page 2 of Barangay_Certification_of_Marginalized_Sector.docx (Certification for assistance request). The health condition is stored but not printed: the form has no line for it.
  assistance: {
    id: "assistance",
    documentCode: "ASSISTANCE",
    paperSize: "short",
    paper,
    formFit: {
      fields: {
        name: { y: 199.9, w: 160 },
        address: { y: 224.8 },
        years: { x: 493.5, y: 224.8, w: 15 },
        sector: { y: 299.2 },
        relationship: { y: 398.8 },
        underName: { y: 398.8 },
        day: { x: 173.7, y: 521.9 },
        month: { y: 521.9 },
      },
      // Centres of the image's "( )" pairs (financial, medical, burial; oneself, his or her).
      marks: {
        "assistanceType:Financial": { x: 379.7, y: 357.6 },
        "assistanceType:Medical": { x: 446.9, y: 357.6 },
        "assistanceType:Burial": { x: 504.3, y: 357.6 },
        "for:Myself": { x: 395.9, y: 383.2 },
        "for:Someone else": { x: 470.9, y: 383.2 },
      },
    },
    // Patch 364: moved after the 2026-12-01 paper test of the Assistance sheet (photo against the blanks of the pre-printed paper, +/- 2 pt; x was right everywhere). Name 20.9 pt down onto the first blank,
    // address and years 17.6 down onto the second, sector 4, relationship and underName 12.6 up, day and month 32.8 up, marks 4.7 (row 1) and 9 (row 2) up. Text sits about 13 px (4.7 pt) above its underline.
    // Only Financial and Myself were seen printed; Medical, Burial and Someone else share their rows and x (parentheses centres checked on the paper); relationship and underName were not printed in the sample (position from the blank).
    fields: [
      { key: "name", x: 203, y: 222.5, w: 165, page: 1 },
      { key: "address", x: 123, y: 244.2, w: 160, page: 1 },
      { key: "years", x: 495, y: 244.2, w: 14, page: 1 },
      { key: "sector", x: 222, y: 304.6, w: 200, page: 1 },
      { key: "relationship", x: 74, y: 388, w: 175, page: 1 },
      { key: "underName", x: 340, y: 388, w: 190, page: 1 },
      { key: "day", x: 174, y: 490.8, w: 36, align: "center", page: 1 },
      { key: "month", x: 227, y: 490.8, w: 130, page: 1 },
    ],
    // The sample .docx has "(X)" pre-typed on financial and oneself; blank stock must show "( )" for these marks.
    marks: [
      { key: "assistanceType", when: "Financial", x: 379.5, y: 353, page: 1 },
      { key: "assistanceType", when: "Medical", x: 445, y: 353, page: 1 },
      { key: "assistanceType", when: "Burial", x: 502, y: 353, page: 1 },
      { key: "for", when: "Myself", x: 395.5, y: 374.2, page: 1 },
      { key: "for", when: "Someone else", x: 469, y: 374.2, page: 1 },
    ],
  },
  // Certification of Residency (patch 368), on the blank form image made from the barangay's Word file: letterhead, title, "To Whom It May Concern:", the three label rows and the footer. The whole body is typed text (`residencyBody.ts`), then "Issued this ..." and the signatory; they follow the length of the body (`bodyShift` = (lines + 1) x 16.77 pt for "Issued this", `signatoryShift` = the signature name 8 lines under it but never lower than line 18, both added to `y` through `dyKey`, so the base `y` below is line 0). As in the Word print: no "HON.", name and position bold 12 pt centred on x 450, about 7 lines of room above the name for the wet signature. The ID, OR and Date values sit on the label rows (label centres 605.3, 617.6, 630.9; colon x 217, value x 223.5, Verdana 9 pt). Positions come from the Word print measured on paper (patch 368 analysis); still calibrate on the barangay's printer.
  residency: {
    id: "residency",
    documentCode: "RESIDENCY",
    paperSize: "short",
    paper,
    blankStock: true,
    unsignedDataOnly: true,
    fields: [
      ...residencyBodyLines(),
      {
        key: "issuedLine",
        x: 108,
        y: RESIDENCY_BODY_TOP,
        w: 432,
        size: 12,
        font: "formRegular",
        dyKey: "bodyShift",
      },
      {
        key: "signatoryName",
        x: 450,
        y: RESIDENCY_BODY_TOP,
        w: 180,
        align: "center",
        size: 12,
        font: "form",
        dyKey: "signatoryShift",
      },
      {
        key: "signatoryPosition",
        x: 450,
        y: RESIDENCY_BODY_TOP + 17.5,
        w: 180,
        align: "center",
        size: 12,
        font: "form",
        dyKey: "signatoryShift",
      },
      {
        key: "idPresented",
        x: 223.5,
        y: 598.7,
        w: 316,
        size: 9,
        font: "formRegular",
      },
      {
        key: "orNumber",
        x: 223.5,
        y: 611.0,
        w: 316,
        size: 9,
        font: "formRegular",
      },
      {
        key: "footerDate",
        x: 223.5,
        y: 624.3,
        w: 316,
        size: 9,
        font: "formRegular",
      },
    ],
    // The "DOCUMENTARY STAMP TAX PAID" box of the Word print (patch 369), under the three footer rows: its left edge on the label column (x 72), top 15 pt under the Date issued row, Arial 9 pt, a row every 13.8 pt, the values on short rules from x 114 (read from the barangay's printed sample, 0.64 pt per pixel). Measured on a photo: still calibrate on the printer (the stamp box can be moved on its own in Printing setup).
    stamp: {
      x: 72,
      y: 645,
      w: 217,
      h: 60,
      fontPt: 9,
      linePt: 13.8,
      padPt: 1.5,
      padXPt: 7,
      valueDx: 114,
      rules: true,
      valueBold: false,
      colonGap: true,
    },
  },
  // First-Time Jobseeker packet on 8.5 x 13 in: page 0 Applicant sheet, page 1 Oath of Undertaking, page 2 Certification. The witness name and the Date line print as in the barangay's filled certifications (decision 118, patch 340; it replaces the old rule that the witness is never printed); the signature and thumbmark stay blank, and the applicant photo prints under the signature as in the barangay's Word file (patch 341) when the resident has one on file. `y` = rule y minus 10.2 pt, as the other values on these sheets; rule positions measured on jobseeker-1.png and jobseeker-2.png.
  jobseeker: {
    id: "jobseeker",
    documentCode: "FIRST_TIME_JOBSEEKER",
    paperSize: "long",
    paper: longPaper,
    blankStock: true,
    // Patch 373: the Certification (sheet 2) is the barangay's pre-printed, signed paper; the other two sheets always print with their form.
    paperSheets: [2],
    sheetCount: 3,
    // Every Jobseeker value is Verdana Bold, the font of the barangay's Word file (patch 344); Cambria looked small beside the Verdana form text.
    fields: ([
      { key: "name", x: 118, y: 210.3, w: 326, size: 11 },
      { key: "birthdate", x: 152, y: 237.5, w: 186, size: 11 },
      { key: "ageNumber", x: 395, y: 237.5, w: 78, size: 11 },
      ...addressLines(),
      { key: "yearsResident", x: 378, y: 346.3, w: 126, size: 11 },
      { key: "sex", x: 153, y: 373.5, w: 94, size: 11 },
      { key: "civilStatus", x: 326, y: 373.5, w: 140, size: 11 },
      { key: "educationalAttainment", x: 222, y: 400.7, w: 243, size: 11 },
      { key: "course", x: 252, y: 427.9, w: 220, size: 11 },
      { key: "name", x: 88, y: 122.2, w: 250, size: 11, page: 1 },
      {
        key: "ageNumber",
        x: 351,
        y: 122.2,
        w: 34,
        align: "left",
        size: 11,
        page: 1,
      },
      { key: "yearsResident", x: 343, y: 136.9, w: 120, size: 11, page: 1 },
      {
        key: "dayOrdinal",
        x: 155.5,
        y: 586.3,
        w: 30,
        align: "center",
        size: 11,
        page: 1,
      },
      {
        key: "month",
        x: 279,
        y: 586.3,
        w: 120,
        align: "center",
        size: 11,
        page: 1,
      },
      {
        key: "yearShort",
        x: 370,
        y: 586.3,
        w: 16,
        align: "center",
        size: 11,
        page: 1,
      },
      { key: "name", x: 241, y: 231.2, w: 163, size: 11, page: 2 },
      { key: "yearsResident", x: 269, y: 250.4, w: 110, size: 11, page: 2 },
      {
        key: "dayOrdinal",
        x: 173.5,
        y: 418.6,
        w: 44,
        align: "center",
        size: 11,
        page: 2,
      },
      {
        key: "month",
        x: 322,
        y: 418.6,
        w: 124,
        align: "center",
        size: 11,
        page: 2,
      },
      {
        key: "yearShort",
        x: 421,
        y: 418.6,
        w: 16,
        align: "center",
        size: 11,
        page: 2,
      },
      // Oath (patch 347): the witness name sits on the line after Witnessed by: (centre x 424.6) and the form has no rule there or for the Date, as in the barangay's filled Word file; the Date follows the Certification layout, under Barangay Official/Designation/Position (label top y 733, Date label y 773-781, where a rule would be at y 786.2).
      {
        key: "witnessName",
        x: 424.6,
        y: 732,
        w: 206,
        align: "center",
        size: 11,
        page: 1,
      },
      // Designation of the witness, between the rule and "Barangay Official/Designation/Position" (label y 731.9-742.3).
      {
        key: "witnessDesignation",
        x: 424.6,
        y: 753.5,
        w: 206,
        align: "center",
        size: 11,
        page: 1,
        font: "formRegular",
      },
      { key: "date", x: 356, y: 799.3, w: 148, size: 11, page: 1, font: "formRegular" },
      // Certification: the witness name sits on the rule under "Witnessed by:" (rule y 679.1, x 310.0-518.4, redrawn in patch 345 to centre on the label, x 414.2); the Date follows the pre-printed "Date:" (rule y 759.2, x 338.8-493.2; the label and Date rows were moved down 14 pt in jobseeker-2.png, patch 343, to make room for the designation line as in the barangay's Word file).
      {
        key: "witnessName",
        x: 414.2,
        y: 668.9,
        w: 206,
        align: "center",
        size: 11,
        page: 2,
      },
      // Designation of the witness, between the rule (y 679.0) and the label, now at y 704.8-715.3.
      {
        key: "witnessDesignation",
        x: 414.2,
        y: 690,
        w: 206,
        align: "center",
        size: 11,
        page: 2,
        font: "formRegular",
      },
      { key: "date", x: 342, y: 749.2, w: 148, size: 11, page: 2, font: "formRegular" },
      {
        key: "signatoryName",
        x: 430,
        y: 588,
        w: 230,
        align: "center",
        size: 11,
        page: 2,
      },
      {
        key: "signatoryPosition",
        x: 430,
        y: 602,
        w: 230,
        align: "center",
        size: 11,
        page: 2,
      },
      // Certification on the barangay's PRE-PRINTED, already signed paper (patch 373; "Data only"). The paper is not the form image above: its lines sit 10 to 26 pt lower, so these are separate positions, measured on the owner's photo of the paper (2026-12-01, 0.242 pt per pixel, +/- 2 pt; photo slightly tilted): `y` = rule y minus 10.2 pt; patch 374a/375 then raised every paper `y` by 2.9 to 6.7 pt after a paper print at the right scale showed the text baseline 1.4 to 5.2 pt BELOW its rule (now about 1.5 pt above it), as on the other sheets. Rules: Mr./Ms 253.5 (x 252-459), years 273.6 (x 323-379, the paper already prints "years/months" after it, so only the number is typed), day 445.4 (x 138-201), month 445.6 (x 243-402), "20__" 445.9 (x 424-444), Date 773.0 (x 344-539). There is no signatory: the paper carries the printed, signed name of the Punong Barangay. The witness name and designation are not printed on this paper (patch 394, owner request): the paper already has its witness pre-printed.
      { key: "name", x: 255, y: 236.6, w: 202, size: 11, page: 2, sheet: "paper" },
      { key: "yearsNumber", x: 351, y: 257.5, w: 54, align: "center", size: 11, page: 2, sheet: "paper" },
      { key: "dayOrdinal", x: 170, y: 429.9, w: 60, align: "center", size: 11, page: 2, sheet: "paper" },
      { key: "month", x: 322.5, y: 429.0, w: 156, align: "center", size: 11, page: 2, sheet: "paper" },
      { key: "yearShort", x: 434, y: 429.0, w: 20, align: "center", size: 11, page: 2, sheet: "paper" },
      { key: "date", x: 347, y: 757.4, w: 188, size: 11, page: 2, font: "formRegular", sheet: "paper" },
    ] as PrintFieldBox[]).map((field) => ({
      ...field,
      y: Math.round((field.y - JOBSEEKER_LIFT) * 10) / 10,
      font: field.font ?? ("form" as const),
      // The Certification sheet has two sets of positions (form image, pre-printed paper); the others have one.
      ...(field.page === 2 ? { sheet: field.sheet ?? ("form" as const) } : {}),
    })),
    // Centres of the two check boxes on the applicant sheet; an X goes only in the chosen one.
    marks: [
      { key: "jobstart", when: "yes", x: 295.7, y: 558.5 },
      { key: "jobstart", when: "no", x: 403.5, y: 558.5 },
    ],
    // Applicant photo: in the barangay's Word file it sits under "Signature of Applicant", left-aligned with the text block; x/y/w/h are the picture's visible edges measured on a 200 dpi render of that file (x 107.6-254.5, y 692.6-847.8). The form has no pre-printed box, so the photo is cropped to fill this one.
    photo: { x: 107.6, y: 692.6, w: 146.9, h: 155.2 },
  },
}

/** The fields that are printed on the pre-printed paper in "Data only" (the paper sheets of a template with `paperSheets`, without the form-image positions), or every field of a template without them. Used by the calibration screen. */
export function dataOnlyFields(template: PrintTemplate): PrintFieldBox[] {
  const sheets = template.paperSheets
  if (!sheets) return template.fields
  return template.fields.filter(
    (field) => sheets.includes(field.page ?? 0) && field.sheet !== "form",
  )
}
