"use client";

import type { ComponentProps } from "react";
import { Menu } from "@/components/ui/Menu";

/**
 * A Menu for the castings list (a card's ⋮, its Open and Public buttons, Sort). Back,
 * swiping back or Android's Back closes just the menu and you stay on the list, as with
 * every Menu; the next Back leaves as usual.
 */
export function ListMenu(props: ComponentProps<typeof Menu>) {
  return <Menu {...props} />;
}
