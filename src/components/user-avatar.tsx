import { cn } from "@/lib/utils";

/** Classes ENTIÈRES : Tailwind ne voit pas un nom assemblé à l'exécution. */
const COLORS = [
  "bg-avatar-1",
  "bg-avatar-2",
  "bg-avatar-3",
  "bg-avatar-4",
  "bg-avatar-5",
  "bg-avatar-6",
] as const;

/** Toujours la même couleur pour la même personne, sur tous les téléphones. */
function colorOf(id: string): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

/**
 * « Abdelatif Reziga » → « AR ». `Array.from` et non `[0]` : un caractère
 * hors plan de base (certains signes arabes composés, émojis) tient sur deux
 * unités UTF-16, et `[0]` n'en rendrait que la moitié.
 */
function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
}

/**
 * Les initiales d'un membre sur SA couleur : on voit d'un coup d'œil quel
 * compte est ouvert. Décoratif — le nom doit être écrit ou annoncé à côté.
 */
export function UserAvatar({
  id,
  name,
  className,
}: {
  id: string;
  name: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "text-avatar-foreground flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-medium select-none",
        colorOf(id),
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
