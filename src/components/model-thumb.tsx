"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Shirt } from "lucide-react";
import { Drawer as DrawerPrimitive } from "vaul";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { photoUrl } from "@/lib/storage";
import { cn } from "@/lib/utils";

/** Un chemin du bucket (`photo_path`) ou une URL déjà construite. */
function resolve(photo: string | null | undefined): string | null {
  if (!photo) return null;
  return /^https?:\/\//.test(photo) ? photo : photoUrl(photo);
}

/**
 * La vignette d'un MODÈLE : l'équipe reconnaît le vêtement d'un coup d'œil
 * au lieu de lire une référence. Sans photo, une icône plutôt qu'un trou.
 *
 * Un simple `<img>` paresseux, pas `next/image` : dans une liste de plusieurs
 * centaines de pièces, une optimisation par vignette coûterait un aller-retour
 * serveur chacune sur un téléphone en 3G.
 */
export function ModelThumb({
  photo,
  className,
}: {
  /** `photo_path` du modèle, ou une URL publique. */
  photo: string | null | undefined;
  /** La taille (`size-9`…) se donne ici. */
  className?: string;
}) {
  const src = resolve(photo);
  return (
    <span
      className={cn(
        "bg-muted text-muted-foreground flex shrink-0 items-center justify-center overflow-hidden rounded-md",
        className,
      )}
      aria-hidden
    >
      {src ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <Shirt className="size-1/2" />
      )}
    </span>
  );
}

/**
 * La vignette qu'on TOUCHE pour voir le vêtement en grand — un tiroir, comme
 * le reste de l'appli. Sans photo, la vignette reste une simple icône.
 *
 * `nested` : la vignette est DÉJÀ dans un tiroir (la liste des pièces de la
 * saisie) ; vaul exige alors un tiroir imbriqué, sinon les deux se battent
 * pour le focus et le toucher.
 */
export function ModelPhotoButton({
  photo,
  name,
  className,
  nested = false,
}: {
  photo: string | null | undefined;
  name: string;
  className?: string;
  nested?: boolean;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const src = resolve(photo);

  if (!src) return <ModelThumb photo={null} className={className} />;

  const Root = nested ? DrawerPrimitive.NestedRoot : Drawer;

  return (
    <>
      <button
        type="button"
        aria-label={t("picker.viewPhoto", { name })}
        // Ni la case de la liste ni le lien de la ligne ne doivent réagir.
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className={cn(
          "press focus-visible:ring-ring/50 shrink-0 rounded-md outline-none focus-visible:ring-[3px]",
          className,
        )}
      >
        <ModelThumb photo={src} className="size-full" />
      </button>
      <Root open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[92svh]">
          <DrawerHeader className="pb-2 text-start">
            <DrawerTitle className="text-lg">{name}</DrawerTitle>
            <DrawerDescription className="sr-only">{t("picker.photoHint")}</DrawerDescription>
          </DrawerHeader>
          <div className="min-h-0 flex-1 px-4 pb-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={name}
              className="bg-muted mx-auto max-h-[70svh] w-full rounded-lg object-contain"
            />
          </div>
        </DrawerContent>
      </Root>
    </>
  );
}
