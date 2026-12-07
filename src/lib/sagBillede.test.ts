import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
const upload = vi.fn();
const from = vi.fn(() => ({ upload }));
let klient: unknown = { rpc, storage: { from } };

vi.mock("./supabaseClient", () => ({ getSupabaseClient: () => klient }));

import { billedExt, sendSagBillede, kanSendeSagBillede, statusVisning, erIgang, hentEgneSagBilleder } from "./sagBillede";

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

describe("status til montøren", () => {
  const nu = Date.parse("2026-12-07T12:00:00Z");
  const base = { id: "1", filnavn: "SMU-0423_andreas_01.jpg", endeligtFilnavn: null, fejl: null, createdAt: "2026-12-07T11:58:00Z" };

  it("viser afventer, gemt (med endeligt navn) og fejl", () => {
    expect(statusVisning({ ...base, status: "afventer" }, nu)).toEqual({
      tekst: "Afventer overførsel til sagsmappen: SMU-0423_andreas_01.jpg",
      tone: "info",
    });
    expect(statusVisning({ ...base, status: "gemt", endeligtFilnavn: "SMU-0423_andreas_01 (2).jpg" }, nu).tekst).toBe(
      "Gemt i sagsmappen: SMU-0423_andreas_01 (2).jpg"
    );
    const f = statusVisning({ ...base, status: "fejl", fejl: "netværk" }, nu);
    expect(f.tone).toBe("error");
    expect(f.tekst).toContain("netværk");
  });

  it("en hængende upload efter 10 min er en fejl og afventes ikke længere", () => {
    const gammel = { ...base, status: "uploader" as const, createdAt: "2026-12-07T11:40:00Z" };
    expect(statusVisning(gammel, nu).tone).toBe("error");
    expect(erIgang(gammel, nu)).toBe(false);
    expect(erIgang({ ...base, status: "uploader" }, nu)).toBe(true);
    expect(erIgang({ ...base, status: "afventer" }, nu)).toBe(true);
    expect(erIgang({ ...base, status: "gemt" }, nu)).toBe(false);
  });

  it("henter kun egne Tid-rækker for sagen", async () => {
    const kæde: Record<string, unknown> = {};
    const eq = vi.fn(() => kæde);
    Object.assign(kæde, {
      select: vi.fn(() => kæde),
      eq,
      gte: vi.fn(() => kæde),
      order: vi.fn(() => kæde),
      limit: vi.fn(async () => ({
        data: [{ id: "r1", filnavn: "a.jpg", endeligt_filnavn: "a.jpg", status: "gemt", fejl: null, created_at: "x" }],
        error: null,
      })),
    });
    klient = {
      from: vi.fn(() => kæde),
      auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) },
    };
    const r = await hentEgneSagBilleder("s1");
    expect(eq).toHaveBeenCalledWith("sag_id", "s1");
    expect(eq).toHaveBeenCalledWith("kilde", "tid");
    expect(eq).toHaveBeenCalledWith("created_by", "u1");
    expect(r[0]).toMatchObject({ id: "r1", status: "gemt", endeligtFilnavn: "a.jpg" });
  });
});
