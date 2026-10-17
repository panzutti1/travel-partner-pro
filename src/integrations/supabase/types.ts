export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: Json
          entity: string
          entity_id: string | null
          id: number
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          entity: string
          entity_id?: string | null
          id?: never
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          entity?: string
          entity_id?: string | null
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_accounts: {
        Row: {
          account_last4: string
          account_name: string
          bank_name: string
          code: string
          created_at: string
          currency: string
          id: string
          is_active: boolean
          opening_balance: number
          opening_date: string
          statement_balance: number | null
          statement_date: string | null
        }
        Insert: {
          account_last4?: string
          account_name: string
          bank_name: string
          code: string
          created_at?: string
          currency?: string
          id?: string
          is_active?: boolean
          opening_balance?: number
          opening_date?: string
          statement_balance?: number | null
          statement_date?: string | null
        }
        Update: {
          account_last4?: string
          account_name?: string
          bank_name?: string
          code?: string
          created_at?: string
          currency?: string
          id?: string
          is_active?: boolean
          opening_balance?: number
          opening_date?: string
          statement_balance?: number | null
          statement_date?: string | null
        }
        Relationships: []
      }
      bank_transactions: {
        Row: {
          amount: number
          bank_account_id: string
          booking_id: string | null
          client_id: string | null
          created_at: string
          created_by: string | null
          description: string
          direction: Database["public"]["Enums"]["bank_direction"]
          external_ref: string
          hotel_id: string | null
          id: string
          idempotency_key: string
          is_reconciled: boolean
          payment_id: string | null
          ref: string
          transfer_group: string | null
          txn_date: string
          txn_type: Database["public"]["Enums"]["bank_txn_type"]
        }
        Insert: {
          amount: number
          bank_account_id: string
          booking_id?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          direction: Database["public"]["Enums"]["bank_direction"]
          external_ref?: string
          hotel_id?: string | null
          id?: string
          idempotency_key: string
          is_reconciled?: boolean
          payment_id?: string | null
          ref: string
          transfer_group?: string | null
          txn_date: string
          txn_type: Database["public"]["Enums"]["bank_txn_type"]
        }
        Update: {
          amount?: number
          bank_account_id?: string
          booking_id?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          direction?: Database["public"]["Enums"]["bank_direction"]
          external_ref?: string
          hotel_id?: string | null
          id?: string
          idempotency_key?: string
          is_reconciled?: boolean
          payment_id?: string | null
          ref?: string
          transfer_group?: string | null
          txn_date?: string
          txn_type?: Database["public"]["Enums"]["bank_txn_type"]
        }
        Relationships: [
          {
            foreignKeyName: "bank_transactions_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_account_balances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_transactions_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_transactions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_transactions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "client_balances"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "bank_transactions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_transactions_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotel_balances"
            referencedColumns: ["hotel_id"]
          },
          {
            foreignKeyName: "bank_transactions_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_transactions_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_events: {
        Row: {
          action: string
          actor_id: string | null
          booking_id: string
          comment: string
          created_at: string
          details: Json
          id: number
        }
        Insert: {
          action: string
          actor_id?: string | null
          booking_id: string
          comment?: string
          created_at?: string
          details?: Json
          id?: never
        }
        Update: {
          action?: string
          actor_id?: string | null
          booking_id?: string
          comment?: string
          created_at?: string
          details?: Json
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "booking_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_events_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          adults: number
          below_min_requested: boolean
          cancel_reason: string | null
          cancelled_at: string | null
          check_in: string
          check_out: string
          children: number
          client_id: string
          created_at: string
          credit_amount: number
          credit_override_approved_at: string | null
          credit_override_approved_by: string | null
          currency: string
          deposit_required: number
          discount: number
          expected_payment_method:
            | Database["public"]["Enums"]["payment_method"]
            | null
          finance_reviewed_at: string | null
          finance_reviewed_by: string | null
          gross_profit: number | null
          guest_names: string
          hotel_confirmation_path: string | null
          hotel_confirmation_ref: string | null
          hotel_confirmed_at: string | null
          hotel_confirmed_by: string | null
          hotel_id: string
          id: string
          internal_notes: string
          meal_plan: string
          nights: number | null
          payment_due_date: string | null
          payment_status: Database["public"]["Enums"]["payment_status"]
          prepaid_amount: number
          price_exception_approved_at: string | null
          price_exception_approved_by: string | null
          price_exception_reason: string
          price_request_id: string | null
          pricing_unit: Database["public"]["Enums"]["pricing_unit"]
          rate_id: string
          ref: string
          reservation_assignee: string | null
          reservation_status: Database["public"]["Enums"]["reservation_status"]
          room_type: string
          rooms: number
          sales_employee_id: string
          sales_status: Database["public"]["Enums"]["sales_status"]
          special_requests: string
          submitted_at: string | null
          total_cost: number
          total_sell: number
          unit_cost: number
          unit_extra: number
          unit_min_price: number
          unit_sell_price: number
          units: number
          updated_at: string
        }
        Insert: {
          adults: number
          below_min_requested?: boolean
          cancel_reason?: string | null
          cancelled_at?: string | null
          check_in: string
          check_out: string
          children?: number
          client_id: string
          created_at?: string
          credit_amount?: number
          credit_override_approved_at?: string | null
          credit_override_approved_by?: string | null
          currency?: string
          deposit_required?: number
          discount?: number
          expected_payment_method?:
            | Database["public"]["Enums"]["payment_method"]
            | null
          finance_reviewed_at?: string | null
          finance_reviewed_by?: string | null
          gross_profit?: number | null
          guest_names?: string
          hotel_confirmation_path?: string | null
          hotel_confirmation_ref?: string | null
          hotel_confirmed_at?: string | null
          hotel_confirmed_by?: string | null
          hotel_id: string
          id?: string
          internal_notes?: string
          meal_plan: string
          nights?: number | null
          payment_due_date?: string | null
          payment_status?: Database["public"]["Enums"]["payment_status"]
          prepaid_amount?: number
          price_exception_approved_at?: string | null
          price_exception_approved_by?: string | null
          price_exception_reason?: string
          price_request_id?: string | null
          pricing_unit: Database["public"]["Enums"]["pricing_unit"]
          rate_id: string
          ref: string
          reservation_assignee?: string | null
          reservation_status?: Database["public"]["Enums"]["reservation_status"]
          room_type: string
          rooms: number
          sales_employee_id: string
          sales_status?: Database["public"]["Enums"]["sales_status"]
          special_requests?: string
          submitted_at?: string | null
          total_cost: number
          total_sell: number
          unit_cost: number
          unit_extra?: number
          unit_min_price: number
          unit_sell_price: number
          units: number
          updated_at?: string
        }
        Update: {
          adults?: number
          below_min_requested?: boolean
          cancel_reason?: string | null
          cancelled_at?: string | null
          check_in?: string
          check_out?: string
          children?: number
          client_id?: string
          created_at?: string
          credit_amount?: number
          credit_override_approved_at?: string | null
          credit_override_approved_by?: string | null
          currency?: string
          deposit_required?: number
          discount?: number
          expected_payment_method?:
            | Database["public"]["Enums"]["payment_method"]
            | null
          finance_reviewed_at?: string | null
          finance_reviewed_by?: string | null
          gross_profit?: number | null
          guest_names?: string
          hotel_confirmation_path?: string | null
          hotel_confirmation_ref?: string | null
          hotel_confirmed_at?: string | null
          hotel_confirmed_by?: string | null
          hotel_id?: string
          id?: string
          internal_notes?: string
          meal_plan?: string
          nights?: number | null
          payment_due_date?: string | null
          payment_status?: Database["public"]["Enums"]["payment_status"]
          prepaid_amount?: number
          price_exception_approved_at?: string | null
          price_exception_approved_by?: string | null
          price_exception_reason?: string
          price_request_id?: string | null
          pricing_unit?: Database["public"]["Enums"]["pricing_unit"]
          rate_id?: string
          ref?: string
          reservation_assignee?: string | null
          reservation_status?: Database["public"]["Enums"]["reservation_status"]
          room_type?: string
          rooms?: number
          sales_employee_id?: string
          sales_status?: Database["public"]["Enums"]["sales_status"]
          special_requests?: string
          submitted_at?: string | null
          total_cost?: number
          total_sell?: number
          unit_cost?: number
          unit_extra?: number
          unit_min_price?: number
          unit_sell_price?: number
          units?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "client_balances"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "bookings_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_credit_override_approved_by_fkey"
            columns: ["credit_override_approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_finance_reviewed_by_fkey"
            columns: ["finance_reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_hotel_confirmed_by_fkey"
            columns: ["hotel_confirmed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotel_balances"
            referencedColumns: ["hotel_id"]
          },
          {
            foreignKeyName: "bookings_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_price_exception_approved_by_fkey"
            columns: ["price_exception_approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_price_request_id_fkey"
            columns: ["price_request_id"]
            isOneToOne: false
            referencedRelation: "price_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_rate_id_fkey"
            columns: ["rate_id"]
            isOneToOne: false
            referencedRelation: "hotel_rates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_reservation_assignee_fkey"
            columns: ["reservation_assignee"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_sales_employee_id_fkey"
            columns: ["sales_employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      client_ledger: {
        Row: {
          amount: number
          bank_txn_id: string | null
          booking_id: string | null
          client_id: string
          created_at: string
          created_by: string | null
          description: string
          entry_date: string
          entry_type: Database["public"]["Enums"]["client_entry_type"]
          id: number
          idempotency_key: string
          payment_id: string | null
        }
        Insert: {
          amount: number
          bank_txn_id?: string | null
          booking_id?: string | null
          client_id: string
          created_at?: string
          created_by?: string | null
          description?: string
          entry_date?: string
          entry_type: Database["public"]["Enums"]["client_entry_type"]
          id?: never
          idempotency_key: string
          payment_id?: string | null
        }
        Update: {
          amount?: number
          bank_txn_id?: string | null
          booking_id?: string | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          description?: string
          entry_date?: string
          entry_type?: Database["public"]["Enums"]["client_entry_type"]
          id?: never
          idempotency_key?: string
          payment_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_ledger_bank_txn_id_fkey"
            columns: ["bank_txn_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_ledger_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_ledger_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "client_balances"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "client_ledger_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_ledger_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_ledger_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          account_manager_id: string | null
          billing_address: string
          client_type: Database["public"]["Enums"]["client_type"]
          code: string
          contact_name: string
          created_at: string
          created_by: string | null
          credit_limit: number
          email: string
          id: string
          name: string
          notes: string
          payment_terms_days: number
          phone: string
          registration_no: string
          status: Database["public"]["Enums"]["record_status"]
          tax_id: string
          updated_at: string
        }
        Insert: {
          account_manager_id?: string | null
          billing_address?: string
          client_type?: Database["public"]["Enums"]["client_type"]
          code: string
          contact_name?: string
          created_at?: string
          created_by?: string | null
          credit_limit?: number
          email?: string
          id?: string
          name: string
          notes?: string
          payment_terms_days?: number
          phone?: string
          registration_no?: string
          status?: Database["public"]["Enums"]["record_status"]
          tax_id?: string
          updated_at?: string
        }
        Update: {
          account_manager_id?: string | null
          billing_address?: string
          client_type?: Database["public"]["Enums"]["client_type"]
          code?: string
          contact_name?: string
          created_at?: string
          created_by?: string | null
          credit_limit?: number
          email?: string
          id?: string
          name?: string
          notes?: string
          payment_terms_days?: number
          phone?: string
          registration_no?: string
          status?: Database["public"]["Enums"]["record_status"]
          tax_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "clients_account_manager_id_fkey"
            columns: ["account_manager_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clients_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hotel_ledger: {
        Row: {
          amount: number
          bank_txn_id: string | null
          booking_id: string | null
          created_at: string
          created_by: string | null
          description: string
          due_date: string | null
          entry_date: string
          entry_type: Database["public"]["Enums"]["hotel_entry_type"]
          hotel_id: string
          id: number
          idempotency_key: string
        }
        Insert: {
          amount: number
          bank_txn_id?: string | null
          booking_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          due_date?: string | null
          entry_date?: string
          entry_type: Database["public"]["Enums"]["hotel_entry_type"]
          hotel_id: string
          id?: never
          idempotency_key: string
        }
        Update: {
          amount?: number
          bank_txn_id?: string | null
          booking_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          due_date?: string | null
          entry_date?: string
          entry_type?: Database["public"]["Enums"]["hotel_entry_type"]
          hotel_id?: string
          id?: never
          idempotency_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "hotel_ledger_bank_txn_id_fkey"
            columns: ["bank_txn_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_ledger_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_ledger_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_ledger_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotel_balances"
            referencedColumns: ["hotel_id"]
          },
          {
            foreignKeyName: "hotel_ledger_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotels"
            referencedColumns: ["id"]
          },
        ]
      }
      hotel_rates: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          cancellation_terms: string
          created_at: string
          created_by: string | null
          currency: string
          extra_charges: number
          hotel_id: string
          id: string
          meal_plan: string
          min_sell_price: number
          notes: string
          occupancy: number
          pricing_unit: Database["public"]["Enums"]["pricing_unit"]
          priority: number
          room_type: string
          source_request_id: string | null
          status: Database["public"]["Enums"]["rate_status"]
          supplier_cost: number
          supplier_quote_ref: string | null
          taxes_note: string
          updated_at: string
          updated_by: string | null
          valid_from: string
          valid_to: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          cancellation_terms?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          extra_charges?: number
          hotel_id: string
          id?: string
          meal_plan?: string
          min_sell_price: number
          notes?: string
          occupancy?: number
          pricing_unit?: Database["public"]["Enums"]["pricing_unit"]
          priority?: number
          room_type: string
          source_request_id?: string | null
          status?: Database["public"]["Enums"]["rate_status"]
          supplier_cost: number
          supplier_quote_ref?: string | null
          taxes_note?: string
          updated_at?: string
          updated_by?: string | null
          valid_from: string
          valid_to: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          cancellation_terms?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          extra_charges?: number
          hotel_id?: string
          id?: string
          meal_plan?: string
          min_sell_price?: number
          notes?: string
          occupancy?: number
          pricing_unit?: Database["public"]["Enums"]["pricing_unit"]
          priority?: number
          room_type?: string
          source_request_id?: string | null
          status?: Database["public"]["Enums"]["rate_status"]
          supplier_cost?: number
          supplier_quote_ref?: string | null
          taxes_note?: string
          updated_at?: string
          updated_by?: string | null
          valid_from?: string
          valid_to?: string
        }
        Relationships: [
          {
            foreignKeyName: "hotel_rates_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_rates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_rates_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotel_balances"
            referencedColumns: ["hotel_id"]
          },
          {
            foreignKeyName: "hotel_rates_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_rates_source_request_id_fkey"
            columns: ["source_request_id"]
            isOneToOne: false
            referencedRelation: "price_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_rates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hotels: {
        Row: {
          account_manager_id: string | null
          address: string
          category: string
          code: string
          contact_name: string
          contract_end: string | null
          contract_ref: string | null
          contract_start: string | null
          created_at: string
          created_by: string | null
          currency: string
          destination: string
          email: string
          id: string
          is_contracted: boolean
          name: string
          notes: string
          payment_terms_days: number
          phone: string
          status: Database["public"]["Enums"]["record_status"]
          updated_at: string
        }
        Insert: {
          account_manager_id?: string | null
          address?: string
          category?: string
          code: string
          contact_name?: string
          contract_end?: string | null
          contract_ref?: string | null
          contract_start?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          destination: string
          email?: string
          id?: string
          is_contracted?: boolean
          name: string
          notes?: string
          payment_terms_days?: number
          phone?: string
          status?: Database["public"]["Enums"]["record_status"]
          updated_at?: string
        }
        Update: {
          account_manager_id?: string | null
          address?: string
          category?: string
          code?: string
          contact_name?: string
          contract_end?: string | null
          contract_ref?: string | null
          contract_start?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          destination?: string
          email?: string
          id?: string
          is_contracted?: boolean
          name?: string
          notes?: string
          payment_terms_days?: number
          phone?: string
          status?: Database["public"]["Enums"]["record_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hotels_account_manager_id_fkey"
            columns: ["account_manager_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotels_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          dedupe_key: string | null
          id: string
          kind: string
          link: string | null
          read_at: string | null
          title: string
          user_id: string
        }
        Insert: {
          body?: string
          created_at?: string
          dedupe_key?: string | null
          id?: string
          kind: string
          link?: string | null
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          dedupe_key?: string | null
          id?: string
          kind?: string
          link?: string | null
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_reminders: {
        Row: {
          booking_id: string
          check_in: string
          created_at: string
          id: number
          kind: string
          notified_user: string | null
          outstanding: number
        }
        Insert: {
          booking_id: string
          check_in: string
          created_at?: string
          id?: never
          kind: string
          notified_user?: string | null
          outstanding: number
        }
        Update: {
          booking_id?: string
          check_in?: string
          created_at?: string
          id?: never
          kind?: string
          notified_user?: string | null
          outstanding?: number
        }
        Relationships: [
          {
            foreignKeyName: "payment_reminders_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_reminders_notified_user_fkey"
            columns: ["notified_user"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          bank_account_id: string | null
          bank_ref: string
          booking_id: string
          client_id: string
          created_at: string
          id: string
          idempotency_key: string
          is_deposit: boolean
          method: Database["public"]["Enums"]["payment_method"]
          paid_on: string
          receipt_path: string | null
          recorded_by: string
          ref: string
          rejection_reason: string | null
          status: Database["public"]["Enums"]["payment_record_status"]
          verified_at: string | null
          verified_by: string | null
        }
        Insert: {
          amount: number
          bank_account_id?: string | null
          bank_ref?: string
          booking_id: string
          client_id: string
          created_at?: string
          id?: string
          idempotency_key: string
          is_deposit?: boolean
          method: Database["public"]["Enums"]["payment_method"]
          paid_on: string
          receipt_path?: string | null
          recorded_by: string
          ref: string
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["payment_record_status"]
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          amount?: number
          bank_account_id?: string | null
          bank_ref?: string
          booking_id?: string
          client_id?: string
          created_at?: string
          id?: string
          idempotency_key?: string
          is_deposit?: boolean
          method?: Database["public"]["Enums"]["payment_method"]
          paid_on?: string
          receipt_path?: string | null
          recorded_by?: string
          ref?: string
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["payment_record_status"]
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_account_balances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "client_balances"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "payments_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      price_requests: {
        Row: {
          adults: number
          assigned_to: string | null
          check_in: string
          check_out: string
          children: number
          client_id: string | null
          created_at: string
          destination: string
          expected_volume: string
          hotel_id: string | null
          id: string
          meal_plan: string
          notes: string
          ref: string
          requested_by: string
          requirements: string
          responded_at: string | null
          responded_by: string | null
          response_deadline: string | null
          response_notes: string
          resulting_rate_id: string | null
          room_type: string
          rooms: number
          status: Database["public"]["Enums"]["price_request_status"]
          updated_at: string
        }
        Insert: {
          adults?: number
          assigned_to?: string | null
          check_in: string
          check_out: string
          children?: number
          client_id?: string | null
          created_at?: string
          destination?: string
          expected_volume?: string
          hotel_id?: string | null
          id?: string
          meal_plan?: string
          notes?: string
          ref: string
          requested_by: string
          requirements?: string
          responded_at?: string | null
          responded_by?: string | null
          response_deadline?: string | null
          response_notes?: string
          resulting_rate_id?: string | null
          room_type: string
          rooms?: number
          status?: Database["public"]["Enums"]["price_request_status"]
          updated_at?: string
        }
        Update: {
          adults?: number
          assigned_to?: string | null
          check_in?: string
          check_out?: string
          children?: number
          client_id?: string | null
          created_at?: string
          destination?: string
          expected_volume?: string
          hotel_id?: string | null
          id?: string
          meal_plan?: string
          notes?: string
          ref?: string
          requested_by?: string
          requirements?: string
          responded_at?: string | null
          responded_by?: string | null
          response_deadline?: string | null
          response_notes?: string
          resulting_rate_id?: string | null
          room_type?: string
          rooms?: number
          status?: Database["public"]["Enums"]["price_request_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_requests_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_requests_client_fk"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "client_balances"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "price_requests_client_fk"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_requests_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotel_balances"
            referencedColumns: ["hotel_id"]
          },
          {
            foreignKeyName: "price_requests_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_requests_rate_fk"
            columns: ["resulting_rate_id"]
            isOneToOne: false
            referencedRelation: "hotel_rates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_requests_responded_by_fkey"
            columns: ["responded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          full_name: string
          id: string
          is_active: boolean
        }
        Insert: {
          created_at?: string
          email?: string
          full_name?: string
          id: string
          is_active?: boolean
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          is_active?: boolean
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      bank_account_balances: {
        Row: {
          account_last4: string | null
          account_name: string | null
          bank_name: string | null
          book_balance: number | null
          code: string | null
          created_at: string | null
          currency: string | null
          id: string | null
          is_active: boolean | null
          opening_balance: number | null
          opening_date: string | null
          statement_balance: number | null
          statement_date: string | null
        }
        Relationships: []
      }
      client_balances: {
        Row: {
          balance: number | null
          client_id: string | null
          prepaid_available: number | null
          receivable: number | null
        }
        Relationships: []
      }
      hotel_balances: {
        Row: {
          hotel_id: string | null
          payable: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      _audit: {
        Args: { _action: string; _details?: Json; _entity: string; _id: string }
        Returns: undefined
      }
      _event: {
        Args: {
          _action: string
          _booking: string
          _comment?: string
          _details?: Json
        }
        Returns: undefined
      }
      _notify: {
        Args: {
          _body: string
          _dedupe?: string
          _kind: string
          _link: string
          _title: string
          _user: string
        }
        Returns: undefined
      }
      _notify_roles: {
        Args: {
          _body: string
          _dedupe?: string
          _kind: string
          _link: string
          _roles: Database["public"]["Enums"]["app_role"][]
          _title: string
        }
        Returns: undefined
      }
      _refresh_payment_status: {
        Args: { _booking: string }
        Returns: undefined
      }
      _require: {
        Args: { _roles: Database["public"]["Enums"]["app_role"][] }
        Returns: undefined
      }
      _today: { Args: never; Returns: string }
      _units: {
        Args: {
          _adults: number
          _children: number
          _nights: number
          _rooms: number
          _unit: Database["public"]["Enums"]["pricing_unit"]
        }
        Returns: number
      }
      approve_rate: { Args: { _id: string }; Returns: undefined }
      archive_rate: { Args: { _id: string }; Returns: undefined }
      booking_money: {
        Args: { _booking: string }
        Returns: {
          collected: number
          credit_covered: number
          due_now: number
          outstanding: number
          pending_paid: number
          prepaid_applied: number
          total_sell: number
          verified_paid: number
        }[]
      }
      find_rates: {
        Args: { _check_in: string; _check_out: string; _hotel: string }
        Returns: {
          approved_at: string | null
          approved_by: string | null
          cancellation_terms: string
          created_at: string
          created_by: string | null
          currency: string
          extra_charges: number
          hotel_id: string
          id: string
          meal_plan: string
          min_sell_price: number
          notes: string
          occupancy: number
          pricing_unit: Database["public"]["Enums"]["pricing_unit"]
          priority: number
          room_type: string
          source_request_id: string | null
          status: Database["public"]["Enums"]["rate_status"]
          supplier_cost: number
          supplier_quote_ref: string | null
          taxes_note: string
          updated_at: string
          updated_by: string | null
          valid_from: string
          valid_to: string
        }[]
        SetofOptions: {
          from: "*"
          to: "hotel_rates"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      has_any_role: {
        Args: { _roles: Database["public"]["Enums"]["app_role"][] }
        Returns: boolean
      }
      has_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"] }
        Returns: boolean
      }
      is_staff: { Args: never; Returns: boolean }
      list_receiving_accounts: {
        Args: never
        Returns: {
          account_name: string
          bank_name: string
          code: string
          currency: string
          id: string
        }[]
      }
      return_rate_to_draft: {
        Args: { _id: string; _note: string }
        Returns: undefined
      }
      save_hotel: { Args: { p: Json }; Returns: string }
      save_rate: { Args: { p: Json }; Returns: string }
      set_user_active: {
        Args: { _active: boolean; _user: string }
        Returns: undefined
      }
      submit_rate: { Args: { _id: string }; Returns: undefined }
    }
    Enums: {
      app_role:
        | "owner"
        | "pricing_manager"
        | "pricing_employee"
        | "sales_manager"
        | "sales_employee"
        | "finance_manager"
        | "finance_employee"
        | "reservation_manager"
        | "reservation_employee"
        | "auditor"
      bank_direction: "in" | "out"
      bank_txn_type:
        | "customer_collection"
        | "client_deposit"
        | "supplier_payment"
        | "expense_payment"
        | "employee_payment"
        | "refund"
        | "bank_fee"
        | "internal_transfer"
        | "deposit"
        | "withdrawal"
        | "adjustment"
      client_entry_type:
        | "opening"
        | "deposit"
        | "booking_charge"
        | "payment"
        | "refund"
        | "adjustment"
        | "reversal"
      client_type: "corporate" | "individual"
      hotel_entry_type:
        | "opening"
        | "booking_liability"
        | "payment"
        | "adjustment"
        | "reversal"
      payment_method: "bank_transfer" | "cash"
      payment_record_status: "pending_verification" | "verified" | "rejected"
      payment_status:
        | "unpaid"
        | "partially_paid"
        | "pending_verification"
        | "on_credit"
        | "paid"
        | "overdue"
        | "refunded"
      price_request_status:
        | "draft"
        | "submitted"
        | "under_review"
        | "more_info_required"
        | "price_provided"
        | "approved"
        | "rejected"
        | "expired"
        | "converted"
      pricing_unit: "per_room_night" | "per_person_night" | "per_room_stay"
      rate_status:
        | "draft"
        | "pending_approval"
        | "active"
        | "expired"
        | "archived"
      record_status: "active" | "inactive" | "archived"
      reservation_status:
        | "not_started"
        | "awaiting_reservation"
        | "contacting_hotel"
        | "awaiting_hotel_response"
        | "confirmed"
        | "unavailable"
        | "alternative_required"
        | "cancelled"
      sales_status:
        | "draft"
        | "submitted"
        | "returned"
        | "finance_review"
        | "approved"
        | "rejected"
        | "cancelled"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: [
        "owner",
        "pricing_manager",
        "pricing_employee",
        "sales_manager",
        "sales_employee",
        "finance_manager",
        "finance_employee",
        "reservation_manager",
        "reservation_employee",
        "auditor",
      ],
      bank_direction: ["in", "out"],
      bank_txn_type: [
        "customer_collection",
        "client_deposit",
        "supplier_payment",
        "expense_payment",
        "employee_payment",
        "refund",
        "bank_fee",
        "internal_transfer",
        "deposit",
        "withdrawal",
        "adjustment",
      ],
      client_entry_type: [
        "opening",
        "deposit",
        "booking_charge",
        "payment",
        "refund",
        "adjustment",
        "reversal",
      ],
      client_type: ["corporate", "individual"],
      hotel_entry_type: [
        "opening",
        "booking_liability",
        "payment",
        "adjustment",
        "reversal",
      ],
      payment_method: ["bank_transfer", "cash"],
      payment_record_status: ["pending_verification", "verified", "rejected"],
      payment_status: [
        "unpaid",
        "partially_paid",
        "pending_verification",
        "on_credit",
        "paid",
        "overdue",
        "refunded",
      ],
      price_request_status: [
        "draft",
        "submitted",
        "under_review",
        "more_info_required",
        "price_provided",
        "approved",
        "rejected",
        "expired",
        "converted",
      ],
      pricing_unit: ["per_room_night", "per_person_night", "per_room_stay"],
      rate_status: [
        "draft",
        "pending_approval",
        "active",
        "expired",
        "archived",
      ],
      record_status: ["active", "inactive", "archived"],
      reservation_status: [
        "not_started",
        "awaiting_reservation",
        "contacting_hotel",
        "awaiting_hotel_response",
        "confirmed",
        "unavailable",
        "alternative_required",
        "cancelled",
      ],
      sales_status: [
        "draft",
        "submitted",
        "returned",
        "finance_review",
        "approved",
        "rejected",
        "cancelled",
      ],
    },
  },
} as const
