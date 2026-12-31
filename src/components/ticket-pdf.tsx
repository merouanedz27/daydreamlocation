"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { fitTicket } from "@/lib/fit-ticket";

/** 4 × 6 pouces : 384 × 576 px CSS (96 px au pouce), 288 × 432 points PDF. */
const WIDTH_PX = 384;
const HEIGHT_PX = 576;
const PAGE_PT: [number, number] = [288, 432];
/** ≈ 290 ppp : plus fin que la tête d'une imprimante thermique (203 / 300 ppp). */
const PIXEL_RATIO = 3;

type TicketPdf = {
  /** Le PDF partagé : une page 4 × 6 par ticket. */
  file: File | null;
  /** Les MÊMES photos, une par ticket, dans l'ordre de la page. */
  images: string[] | null;
  /** Le ticket CLIENT seul, en image, sans la partie retouche du tailleur. */
  customerFile: File | null;
  failed: boolean;
};

const EMPTY: TicketPdf = { file: null, images: null, customerFile: null, failed: false };

const Context = createContext<TicketPdf>(EMPTY);

export const useTicketPdf = () => useContext(Context);

/**
 * Prépare, DÈS L'OUVERTURE du bon, une photo 4 × 6 de chaque ticket
 * (`[data-ticket]`) et le PDF qui les contient.
 *
 * Ces photos servent PARTOUT : à l'écran (l'aperçu montre exactement ce que
 * l'appli de l'imprimante recevra), dans le PDF partagé, et à l'impression.
 * Un seul rendu, plus de différence entre ce qu'on voit et ce qui sort.
 *
 * Photographier plutôt qu'écrire le texte dans le PDF : l'arabe garde sa
 * police et son sens d'écriture, ce qu'une bibliothèque PDF gère mal.
 * Préparé d'avance : Safari refuse d'ouvrir la feuille de partage si le
 * toucher remonte à plus d'un instant.
 */
export function TicketPdfProvider({
  fileName,
  children,
}: {
  fileName: string;
  children: React.ReactNode;
}) {
  const [state, setState] = useState<TicketPdf>(EMPTY);

  useEffect(() => {
    let cancelled = false;
    let urls: string[] = [];
    buildPdf(fileName)
      .then(({ file, blobs, customerFile }) => {
        urls = blobs.map((b) => URL.createObjectURL(b));
        if (cancelled) urls.forEach((u) => URL.revokeObjectURL(u));
        else setState({ file, images: urls, customerFile, failed: false });
      })
      .catch(() => !cancelled && setState({ ...EMPTY, failed: true }));
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [fileName]);

  return <Context.Provider value={state}>{children}</Context.Provider>;
}

async function buildPdf(
  fileName: string,
): Promise<{ file: File; blobs: Blob[]; customerFile: File | null }> {
  const [{ toCanvas }, { PDFDocument }] = await Promise.all([
    import("html-to-image"),
    import("pdf-lib"),
  ]);

  // Polices (l'arabe) et images (le logo) chargées, sinon le ticket sortirait
  // sans logo, dans la police de secours.
  await document.fonts.ready;
  await Promise.all(
    Array.from(document.images).map((img) =>
      img.complete ? undefined : img.decode().catch(() => undefined),
    ),
  );

  const pdf = await PDFDocument.create();
  pdf.setTitle(fileName);
  const blobs: Blob[] = [];

  for (const ticket of Array.from(document.querySelectorAll<HTMLElement>("[data-ticket]"))) {
    const blob = await toJpeg(await snapshot(ticket, toCanvas));
    blobs.push(blob);
    const image = await pdf.embedJpg(await blob.arrayBuffer());
    const page = pdf.addPage(PAGE_PT);
    // La photo fait pile 4 × 6 (texte déjà ajusté) : elle couvre la page.
    page.drawImage(image, { x: 0, y: 0, width: PAGE_PT[0], height: PAGE_PT[1] });
  }

  // Pour le client : une IMAGE, qui s'affiche dans la discussion sans rien
  // ouvrir. Sans partie à détacher, c'est la même photo ; sinon on la refait.
  let customerFile: File | null = null;
  const customer = document.querySelector<HTMLElement>('[data-ticket="customer"]');
  if (customer) {
    const index = Array.from(document.querySelectorAll("[data-ticket]")).indexOf(customer);
    const photo = customer.querySelector("[data-shop-only]")
      ? await toJpeg(await snapshot(customer, toCanvas, true))
      : blobs[index];
    customerFile = new File([photo], `${fileName}.jpg`, { type: "image/jpeg" });
  }

  const bytes = await pdf.save();
  return {
    customerFile,
    file: new File([bytes as BlobPart], `${fileName}.pdf`, { type: "application/pdf" }),
    blobs,
  };
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob"))), "image/jpeg", 0.92),
  );
}

/**
 * Photographie un ticket à la taille EXACTE du papier (4 × 6 pouces), quelle
 * que soit la largeur de l'écran. On en pose une copie hors de l'écran, au bon
 * gabarit, dans le même parent — elle hérite de la langue, du sens et des
 * polices.
 */
async function snapshot(
  ticket: HTMLElement,
  toCanvas: typeof import("html-to-image").toCanvas,
  /** Sans ce qui ne regarde que la boutique (`data-shop-only`). */
  forCustomer = false,
): Promise<HTMLCanvasElement> {
  const copy = ticket.cloneNode(true) as HTMLElement;
  copy.removeAttribute("data-ticket");
  if (forCustomer) copy.querySelectorAll("[data-shop-only]").forEach((el) => el.remove());
  Object.assign(copy.style, {
    position: "fixed",
    top: "0",
    left: "-10000px",
    width: `${WIDTH_PX}px`,
    height: `${HEIGHT_PX}px`,
    maxWidth: "none",
    margin: "0",
    border: "0",
    borderRadius: "0",
    scale: "none",
    visibility: "visible",
  });
  ticket.parentElement!.appendChild(copy);
  try {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    fitTicket(copy);
    const options = {
      width: WIDTH_PX,
      height: HEIGHT_PX,
      pixelRatio: PIXEL_RATIO,
      backgroundColor: "#ffffff",
      // Sans lui, deux images qui ne diffèrent que par `?url=…` (le cas de
      // `/_next/image`) partagent la même entrée de cache : le 2ᵉ logo
      // devenait le 1ᵉʳ.
      includeQueryParams: true,
      // La copie est hors de l'écran : dans l'image, elle se pose à l'origine.
      style: { position: "static", left: "auto", scale: "none" },
    };
    // Safari n'intègre les images et les polices qu'au DEUXIÈME passage : le
    // premier sert d'échauffement.
    await toCanvas(copy, options);
    return await toCanvas(copy, options);
  } finally {
    copy.remove();
  }
}
