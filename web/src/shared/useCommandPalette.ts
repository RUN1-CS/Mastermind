import { ref } from "vue";

/** Shared open state so the header button and the Ctrl/Cmd+K shortcut control the same palette. */
const open = ref(false);
export function useCommandPalette() {
  return {
    open,
    show: () => {
      open.value = true;
    },
    hide: () => {
      open.value = false;
    },
  };
}
