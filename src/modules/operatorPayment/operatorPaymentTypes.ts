export interface OperatorPaymentActor {
  id: string;
  role: string;
  email?: string;
}

export interface AssignOperatorInput {
  operatorId: string | null;
}

export interface OperatorPaymentAllocationInput {
  bookingId: string;
  amount: number;
}

export interface CreateOperatorPaymentInput {
  operatorId: string;
  amount: number;
  currency?: string;
  method: string;
  reference?: string | null;
  paymentDate: string;
  notes?: string | null;
  allocations: OperatorPaymentAllocationInput[];
}

export interface VoidOperatorPaymentInput {
  reason: string;
}

export interface ListOperatorPaymentsFilters {
  operatorId?: string;
  status?: "COMPLETED" | "VOIDED";
  method?: string;
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
  skip: number;
}
