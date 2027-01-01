"use client"

import * as React from "react"
import { cn } from "cn"
import { CloseOnBack } from "@/components/ui/close-on-back"
import { Drawer as DrawerPrimitive } from "vaul"

/**
 * Filet de sécurité contre la page « gelée ». Radix pose
 * `pointer-events: none` sur <body> le temps d'un tiroir ouvert ; si deux
 * tiroirs se croisent (l'un se ferme, l'autre s'ouvre) ou si l'un est démonté
 * en pleine animation, cette valeur peut rester — plus rien ne réagit au
 * toucher. Une fois tout fermé, on la retire.
 */
const OPEN_DIALOG =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'

function releaseBodyIfIdle() {
  if (typeof document === "undefined") return
  if (document.querySelector(OPEN_DIALOG)) return
  if (document.body.style.pointerEvents === "none") {
    document.body.style.pointerEvents = ""
  }
}

/** Après l'animation de fermeture (≈ 500 ms chez vaul). */
function releaseSoon() {
  window.setTimeout(releaseBodyIfIdle, 600)
}

function Drawer({
  open,
  onAnimationEnd,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Root>) {
  // Tiroir contrôlé qui passe à fermé (même s'il est démonté avant la fin).
  React.useEffect(() => {
    if (open === false) releaseSoon()
  }, [open])
  // Démonté en plein milieu (changement de `key`, navigation…).
  React.useEffect(() => () => releaseSoon(), [])

  return (
    <DrawerPrimitive.Root
      data-slot="drawer"
      open={open}
      onAnimationEnd={(isOpen) => {
        onAnimationEnd?.(isOpen)
        if (!isOpen) releaseBodyIfIdle()
      }}
      {...props}
    />
  )
}

function DrawerTrigger({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Trigger>) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />
}

function DrawerPortal({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Portal>) {
  return <DrawerPrimitive.Portal data-slot="drawer-portal" {...props} />
}

function DrawerClose({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Close>) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />
}

function DrawerOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Overlay>) {
  return (
    <DrawerPrimitive.Overlay
      data-slot="drawer-overlay"
      className={cn(
        // Ni flou (redessiné à chaque image sur toute la page : saccades sur
        // téléphone), ni retour à l'état visible entre la fin de l'animation et
        // le démontage : d'où `fill-mode: forwards`.
        "fixed inset-0 z-50 bg-black/30 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 data-closed:[animation-fill-mode:forwards]!",
        className
      )}
      {...props}
    />
  )
}

function DrawerContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Content>) {
  const closeRef = React.useRef<HTMLButtonElement>(null)
  return (
    <DrawerPortal data-slot="drawer-portal">
      <DrawerOverlay />
      <DrawerPrimitive.Content
        data-slot="drawer-content"
        className={cn(
          "group/drawer-content data-closed:[animation-fill-mode:forwards]! fixed z-50 flex h-auto flex-col bg-popover text-sm text-popover-foreground data-[vaul-drawer-direction=bottom]:inset-x-0 data-[vaul-drawer-direction=bottom]:bottom-0 data-[vaul-drawer-direction=bottom]:mt-24 data-[vaul-drawer-direction=bottom]:max-h-[80vh] data-[vaul-drawer-direction=bottom]:rounded-t-xl data-[vaul-drawer-direction=bottom]:border-t data-[vaul-drawer-direction=left]:inset-y-0 data-[vaul-drawer-direction=left]:start-0 data-[vaul-drawer-direction=left]:w-3/4 data-[vaul-drawer-direction=left]:rounded-e-xl data-[vaul-drawer-direction=left]:border-e data-[vaul-drawer-direction=right]:inset-y-0 data-[vaul-drawer-direction=right]:end-0 data-[vaul-drawer-direction=right]:w-3/4 data-[vaul-drawer-direction=right]:rounded-s-xl data-[vaul-drawer-direction=right]:border-s data-[vaul-drawer-direction=top]:inset-x-0 data-[vaul-drawer-direction=top]:top-0 data-[vaul-drawer-direction=top]:mb-24 data-[vaul-drawer-direction=top]:max-h-[80vh] data-[vaul-drawer-direction=top]:rounded-b-xl data-[vaul-drawer-direction=top]:border-b data-[vaul-drawer-direction=left]:sm:max-w-sm data-[vaul-drawer-direction=right]:sm:max-w-sm",
          className
        )}
        {...props}
      >
        <div className="mx-auto mt-4 hidden h-1 w-[100px] shrink-0 rounded-full bg-muted group-data-[vaul-drawer-direction=bottom]/drawer-content:block" />
        {children}
        <CloseOnBack closeRef={closeRef}>
          <DrawerPrimitive.Close ref={closeRef} hidden aria-hidden tabIndex={-1} />
        </CloseOnBack>
      </DrawerPrimitive.Content>
    </DrawerPortal>
  )
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn(
        "flex flex-col gap-0.5 p-4 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-center group-data-[vaul-drawer-direction=top]/drawer-content:text-center md:gap-0.5 md:text-start",
        className
      )}
      {...props}
    />
  )
}

function DrawerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function DrawerTitle({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn(
        "font-heading text-base font-medium text-foreground",
        className
      )}
      {...props}
    />
  )
}

function DrawerDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
}
