import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const output = process.argv[2] ?? "../ZellinkSite/ZellinkSite/public/resources/saas-website-launch-checklist.pdf";
const pdf = await PDFDocument.create();
pdf.setTitle("SaaS Website Launch Checklist");
pdf.setAuthor("Zellink Studio");
pdf.setSubject("A practical checklist for SaaS website conversion, SEO, accessibility, and lead follow-up");
pdf.setKeywords(["SaaS", "website launch", "SEO", "accessibility", "CRM", "lead follow-up"]);
const regular = await pdf.embedFont(StandardFonts.Helvetica);
const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
const ink = rgb(0.13, 0.08, 0.19);
const muted = rgb(0.32, 0.27, 0.38);
const violet = rgb(0.35, 0.16, 0.79);
const lilac = rgb(0.96, 0.94, 0.99);
const line = rgb(0.88, 0.85, 0.91);
const pageW = 612;
const pageH = 792;
const left = 48;
const right = pageW - 48;

const pages = [
  {
    title: "Make the next step clear.",
    intro: "A practical review for an existing or planned SaaS website. Mark an item only after someone has checked it on the live page.",
    sections: [
      ["Positioning and content", [
        "The first screen names the audience, the outcome, and the offer in plain language.",
        "Each important page has one clear primary action and an obvious next step.",
        "Pricing explains scope, assumptions, and what happens after someone asks.",
        "Claims, case studies, metrics, and testimonials are accurate and approved.",
        "Navigation and page links work with touch, keyboard, and a small screen.",
      ]],
      ["Conversion and trust", [
        "Forms ask only for information the team will use to respond or qualify the request.",
        "Privacy and consent wording matches what the form and follow-up actually do.",
        "Success, validation, and error states tell visitors what happened and what to do.",
        "Every new enquiry has an owner, a next step, and a realistic response target.",
        "The requested resource email is separate from optional marketing subscription.",
      ]],
      ["Forms and CRM follow-up", [
        "Submit each public form using a real inbox you control, then check delivery.",
        "The CRM record has the email, source, request time, and current consent status.",
        "Resource delivery works even when the visitor does not opt into marketing.",
        "Marketing consent starts unchecked and describes the email updates clearly.",
        "Double opt-in adds only confirmed subscribers to the marketing audience.",
      ]],
    ],
  },
  {
    title: "Check the details before launch.",
    intro: "Run these checks on a staging build and again after release. Assign an owner to each issue that blocks a visitor from understanding, finding, or contacting you.",
    sections: [
      ["Search and technical readiness", [
        "Page titles and descriptions are distinct and explain the page's purpose.",
        "Canonical URLs use the preferred HTTPS origin and do not point to a preview.",
        "The sitemap includes live pages; robots.txt does not block pages meant to rank.",
        "Redirects send old URLs to the closest useful replacement without a chain.",
        "Images have useful alternative text when they convey meaning; decorative images are hidden.",
        "Structured data matches visible page content and uses only verified facts.",
      ]],
      ["Accessibility and performance", [
        "Every field has a visible label, and errors are connected to the field that needs attention.",
        "The page can be used with a keyboard; focus is visible and follows the page order.",
        "Headings describe sections in order, and buttons and links have clear names.",
        "Text and controls have enough contrast in default, hover, focus, and disabled states.",
        "Test at narrow mobile widths; no text, form controls, or navigation overflow.",
        "Compress large images and confirm the main content appears quickly on mobile data.",
      ]],
      ["Release and the first week", [
        "Check every lead-magnet link from the article pages selected in the CMS.",
        "Verify the delivery email, confirmation email, and unsubscribe route end to end.",
        "Confirm a download-only request is not added to the marketing list.",
        "Review failed deliveries and failed confirmations; retry only with clear consent.",
        "Check that logs avoid storing email addresses, form bodies, or confirmation tokens.",
        "After one week, review visits, form completion, delivery failures, and qualified enquiries.",
      ]],
    ],
  },
];

function wrap(text, font, size, maxWidth) {
  const words = text.split(/\s+/u);
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && font.widthOfTextAtSize(candidate, size) > maxWidth) {
      lines.push(current);
      current = word;
    } else current = candidate;
  }
  if (current) lines.push(current);
  return lines;
}

function drawPage(page, data, index) {
  page.drawRectangle({ x: 0, y: pageH - 62, width: pageW, height: 62, color: ink });
  page.drawText("ZELLINK STUDIO  /  FIELD GUIDE", { x: left, y: pageH - 39, size: 10, font: bold, color: rgb(0.96, 0.92, 1), characterSpacing: 0.7 });
  page.drawText("SAAS WEBSITE LAUNCH CHECKLIST", { x: right - bold.widthOfTextAtSize("SAAS WEBSITE LAUNCH CHECKLIST", 9), y: pageH - 39, size: 9, font: bold, color: rgb(0.82, 0.75, 0.96) });

  let y = pageH - 105;
  page.drawText(data.title, { x: left, y, size: 25, font: bold, color: ink, maxWidth: pageW - 2 * left });
  y -= 25;
  for (const lineText of wrap(data.intro, regular, 10.5, pageW - 2 * left)) {
    page.drawText(lineText, { x: left, y, size: 10.5, font: regular, color: muted });
    y -= 15;
  }
  y -= 8;

  for (const [heading, items] of data.sections) {
    const headingSize = 13;
    const titleWidth = bold.widthOfTextAtSize(heading, headingSize);
    page.drawRectangle({ x: left, y: y - 4, width: titleWidth + 18, height: 23, color: lilac });
    page.drawText(heading, { x: left + 9, y: y + 2, size: headingSize, font: bold, color: ink });
    y -= 30;
    for (const item of items) {
      const lines = wrap(item, regular, 10.2, right - left - 30);
      page.drawRectangle({ x: left + 1, y: y - 1, width: 11, height: 11, borderColor: violet, borderWidth: 1.1 });
      for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
        page.drawText(lines[lineIndex], { x: left + 24, y: y + 1 - lineIndex * 13, size: 10.2, font: regular, color: ink });
      }
      y -= Math.max(18, lines.length * 13 + 4);
    }
    y -= 9;
  }

  page.drawLine({ start: { x: left, y: 46 }, end: { x: right, y: 46 }, thickness: 0.7, color: line });
  page.drawText("Zellink Studio  |  zellinkstudio.com", { x: left, y: 29, size: 8.5, font: regular, color: muted });
  const pageLabel = `${index + 1} / ${pages.length}`;
  page.drawText(pageLabel, { x: right - regular.widthOfTextAtSize(pageLabel, 8.5), y: 29, size: 8.5, font: regular, color: muted });
}

for (const [index, data] of pages.entries()) {
  const page = pdf.addPage([pageW, pageH]);
  drawPage(page, data, index);
}

const bytes = await pdf.save();
const outputPath = resolve(output);
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, bytes);
console.log(`Wrote checklist PDF (${bytes.length} bytes) to ${output}`);
