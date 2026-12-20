export interface CartItem {
  sku: string;
  quantity: number;
  unitPriceCents: number;
}

export interface Cart {
  id: string;
  items: CartItem[];
  totalCents: number;
  currency: string;
}

export interface Customer {
  id: string;
  accountId: string;
}
