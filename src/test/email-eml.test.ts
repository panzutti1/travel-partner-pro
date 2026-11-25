import { describe, expect, it } from "vitest";
import {
  brandedHtml,
  buildEml,
  emlFileName,
  gmailLink,
  headerWord,
  mailtoLink,
  textToHtml,
} from "@/features/email/eml";

const decodeWords = (h: string) =>
  h
    .split(/\r\n /)
    .map((w) => {
      const m = /^=\?UTF-8\?B\?(.*)\?=$/.exec(w);
      if (!m) return w;
      const bin = atob(m[1]!);
      return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    })
    .join("");

describe("email from the employee's own mailbox", () => {
  it("encodes Arabic headers and keeps ASCII as is", () => {
    expect(headerWord("Booking R26-00774")).toBe("Booking R26-00774");
    const ar = "بيان حساب وفاوتشر الحجز R26-00774 — السادة الأفاضل شركة روز ترافيل";
    const enc = headerWord(ar);
    expect(enc).toMatch(/^=\?UTF-8\?B\?/);
    for (const w of enc.split("\r\n ")) expect(w.length).toBeLessThanOrEqual(75);
    expect(decodeWords(enc)).toBe(ar);
  });

  it("builds an unsent Outlook message with the text and every PDF", () => {
    const eml = buildEml({
      to: ["a@x.com", "b@x.com"],
      cc: ["c@x.com"],
      bcc: ["archive@co.com"],
      subject: "بيان حساب",
      text: "السادة الأفاضل",
      html: "<p>السادة الأفاضل</p>",
      attachments: [
        { name: "بيان حساب R1.pdf", bytes: new Uint8Array([37, 80, 68, 70]) },
        { name: "Voucher.pdf", bytes: new Uint8Array([1, 2, 3]) },
      ],
      boundary: "T",
    });
    expect(eml).toContain("X-Unsent: 1\r\n");
    expect(eml).toContain("To: a@x.com, b@x.com\r\n");
    expect(eml).toContain("Cc: c@x.com\r\n");
    expect(eml).toContain("Bcc: archive@co.com\r\n");
    expect(eml).not.toMatch(/^From:/m);
    expect(eml).toContain('multipart/mixed; boundary="mixed-T"');
    expect(eml.match(/Content-Disposition: attachment/g)).toHaveLength(2);
    expect(eml).toContain("filename*=UTF-8''%D8%A8");
    expect(eml).toContain(btoa("%PDF"));
    expect(eml.trimEnd().endsWith("--mixed-T--")).toBe(true);
    // every line within the MIME limit
    for (const l of eml.split("\r\n")) expect(l.length).toBeLessThanOrEqual(998);
  });

  it("leaves out empty CC / BCC", () => {
    const eml = buildEml({ to: ["a@x.com"], subject: "s", text: "t", html: "h", attachments: [] });
    expect(eml).not.toMatch(/^Cc:/m);
    expect(eml).not.toMatch(/^Bcc:/m);
  });

  it("makes Gmail and mailto links", () => {
    const g = gmailLink(["a@x.com"], [], [], "موضوع", "سطر 1\nسطر 2");
    expect(g.startsWith("https://mail.google.com/mail/?view=cm&fs=1&to=a%40x.com&su=")).toBe(true);
    expect(decodeURIComponent(g.split("body=")[1]!)).toBe("سطر 1\nسطر 2");
    const m = mailtoLink(["a@x.com", "b@x.com"], ["c@x.com"], [], "s & t", "x\ny");
    expect(m).toBe("mailto:a@x.com,b@x.com?cc=c%40x.com&subject=s%20%26%20t&body=x%0D%0Ay");
    expect(mailtoLink(["a@x.com"], [], [], "s", null)).toBe("mailto:a@x.com?subject=s");
  });

  it("turns the reviewed text into the branded message", () => {
    expect(textToHtml("أ <b>\n\nhttps://x.com/v/1")).toBe(
      '<p style="margin:0 0 14px">أ &lt;b&gt;</p><p style="margin:0 0 14px"><a href="https://x.com/v/1" style="color:inherit">https://x.com/v/1</a></p>',
    );
    const html = brandedHtml(
      {
        name: "لوكيشن",
        name_en: "LOCATION",
        legal_name: "",
        brand_color: "bad",
        phone: "0100",
        email: "",
        website: "",
        address: "",
        logo: null,
      },
      "نص",
      "ar",
    );
    expect(html).toContain('dir="rtl"');
    expect(html).toContain("#15233b");
    expect(html).toContain("لوكيشن");
  });

  it("names the message file safely", () => {
    expect(emlFileName('بيان: حساب / "R1"')).toBe("بيان- حساب - -R1-.eml");
    expect(emlFileName("")).toBe("email.eml");
  });
});
