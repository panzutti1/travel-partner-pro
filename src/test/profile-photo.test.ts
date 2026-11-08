import { describe, expect, it } from "vitest";
import { cropBox, squarePhoto } from "@/features/profile/photo";

describe("profile photo", () => {
  it("cuts the centred square of any picture", () => {
    expect(cropBox(4000, 3000)).toEqual({ sx: 500, sy: 0, side: 3000 });
    expect(cropBox(1080, 1920)).toEqual({ sx: 0, sy: 420, side: 1080 });
    expect(cropBox(512, 512)).toEqual({ sx: 0, sy: 0, side: 512 });
  });
  it("refuses a file that isn't a picture", async () => {
    await expect(
      squarePhoto(new File(["x"], "cv.pdf", { type: "application/pdf" })),
    ).rejects.toThrow("اختار صورة");
  });
});
