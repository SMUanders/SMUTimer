import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
const upload = vi.fn();
const from = vi.fn(() => ({ upload }));
let klient: unknown = { rpc, storage: { from } };

vi.mock("./supabaseClient", () => ({ getSupabaseClient: () => klient }));

import { billedExt, sendSagBillede, kanSendeSagBillede } from "./sagBillede";

function fil(navn: string, type: string, bytes = 10): File {
  return new File([new Uint8Array(bytes)], navn, { type });
}

describe("billedExt", () => {
  it("bruger MIME-typen", () => {
    expect(billedExt({ type: "image/jpeg", name: "x" })).toBe("jpg");
    expect(billedExt({ type: "image/png" })).toBe("png");
    expect(billedExt({ type: "image/heic" })).toBe("heic");
  });
  it("falder tilbage til filnavnet", () => {
    expect(billedExt({ type: "", name: "IMG_1.JPEG" })).toBe("jpg");
    expect(billedExt({ type: "", name: "a.heif" })).toBe("heif");
  });
  it("afviser andet end billeder", () => {
    expect(billedExt({ type: "application/pdf", name: "a.pdf" })).toBeNull();
    expect(billedExt({ type: "", name: "uden-endelse" })).toBeNull();
    expect(billedExt({ type: "image/gif", name: "a.gif" })).toBeNull();
  });
});

describe("sendSagBillede", () => {
  beforeEach(() => {
    rpc.mockReset();
    upload.mockReset();
    from.mockClear();
    klient = { rpc, storage: { from } };
  });

  it("start -> upload til egen sti -> afslut, og returnerer serverens filnavn", async () => {
    rpc
      .mockResolvedValueOnce({
        data: [{ id: "r1", storage_path: "s1/tid-r1.jpg", filnavn: "SMU-0423_andreas_01.jpg" }],
        error: null,
      })
      .mockResolvedValueOnce({ data: "afventer", error: null });
    upload.mockResolvedValueOnce({ data: {}, error: null });

    const navn = await sendSagBillede("s1", fil("IMG.jpg", "image/jpeg"));

    expect(navn).toBe("SMU-0423_andreas_01.jpg");
    expect(rpc).toHaveBeenNthCalledWith(1, "tid_sag_billede_start", { p_sag_id: "s1", p_ext: "jpg" });
    expect(from).toHaveBeenCalledWith("sag-billeder");
    expect(upload).toHaveBeenCalledWith("s1/tid-r1.jpg", expect.any(File), {
      contentType: "image/jpeg",
      upsert: false,
    });
    expect(rpc).toHaveBeenNthCalledWith(2, "tid_sag_billede_afslut", { p_id: "r1" });
  });

  it("markerer rækken som fejlet, når upload fejler", async () => {
    rpc
      .mockResolvedValueOnce({ data: [{ id: "r2", storage_path: "s1/tid-r2.png", filnavn: "x.png" }], error: null })
      .mockResolvedValueOnce({ data: "fejl", error: null });
    upload.mockResolvedValueOnce({ data: null, error: { message: "netværk" } });

    await expect(sendSagBillede("s1", fil("a.png", "image/png"))).rejects.toThrow(/kunne ikke uploades/);
    expect(rpc).toHaveBeenNthCalledWith(2, "tid_sag_billede_afslut", { p_id: "r2", p_fejl: "netværk" });
  });

  it("oversætter manglende adgang til dansk", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "x" } });
    await expect(sendSagBillede("s1", fil("a.jpg", "image/jpeg"))).rejects.toThrow(/ikke adgang/);
    expect(upload).not.toHaveBeenCalled();
  });

  it("afviser PDF og tomme filer uden at kalde serveren", async () => {
    await expect(sendSagBillede("s1", fil("a.pdf", "application/pdf"))).rejects.toThrow(/Kun billeder/);
    await expect(sendSagBillede("s1", fil("a.jpg", "image/jpeg", 0))).rejects.toThrow(/tomt/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("er slået fra uden Supabase", () => {
    klient = null;
    expect(kanSendeSagBillede()).toBe(false);
  });
});
