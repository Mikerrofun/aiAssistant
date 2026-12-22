import { create } from "zustand";
import type { BillingOperation } from "./types";

interface BillingState {
  balance: number;
  operations: BillingOperation[];
}

export const useBillingStore = create<BillingState>(() => ({
  balance: 0,
  operations: [],
}));
