export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      access_approval_limits: {
        Row: {
          created_at: string;
          currency: string;
          maximum_amount: number;
          permission: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          currency: string;
          maximum_amount: number;
          permission: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          currency?: string;
          maximum_amount?: number;
          permission?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "access_approval_limits_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      access_assignments: {
        Row: {
          created_at: string;
          role_code: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          role_code: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          role_code?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "access_assignments_role_code_fkey";
            columns: ["role_code"];
            isOneToOne: false;
            referencedRelation: "access_roles";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "access_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      access_pages: {
        Row: {
          created_at: string;
          grants: string[];
          key: string;
          show_perms: string[];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          grants?: string[];
          key: string;
          show_perms?: string[];
        };
        Update: {
          created_at?: string;
          grants?: string[];
          key?: string;
          show_perms?: string[];
        };
        Relationships: [];
      };
      access_permissions: {
        Row: {
          created_at: string;
          permission: string;
          role_code: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          permission: string;
          role_code: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          permission?: string;
          role_code?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "access_permissions_role_code_fkey";
            columns: ["role_code"];
            isOneToOne: false;
            referencedRelation: "access_roles";
            referencedColumns: ["code"];
          },
        ];
      };
      access_role_pages: {
        Row: {
          created_at: string;
          page_key: string;
          role_code: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          page_key: string;
          role_code: string;
        };
        Update: {
          created_at?: string;
          page_key?: string;
          role_code?: string;
        };
        Relationships: [
          {
            foreignKeyName: "access_role_pages_page_key_fkey";
            columns: ["page_key"];
            isOneToOne: false;
            referencedRelation: "access_pages";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "access_role_pages_role_code_fkey";
            columns: ["role_code"];
            isOneToOne: false;
            referencedRelation: "access_roles";
            referencedColumns: ["code"];
          },
        ];
      };
      access_roles: {
        Row: {
          code: string;
          created_at: string;
          label_ar: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          label_ar: string;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          label_ar?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      access_user_pages: {
        Row: {
          mode: string;
          page_key: string;
          set_at: string;
          set_by: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          mode: string;
          page_key: string;
          set_at?: string;
          set_by?: string | null;
          user_id: string;
        };
        Update: {
          mode?: string;
          page_key?: string;
          set_at?: string;
          set_by?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "access_user_pages_page_key_fkey";
            columns: ["page_key"];
            isOneToOne: false;
            referencedRelation: "access_pages";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "access_user_pages_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      accommodation_documents: {
        Row: {
          accommodation_id: string;
          created_at: string;
          created_by: string | null;
          file_name: string;
          id: string;
          kind: string;
          mime_type: string;
          notes: string;
          size_bytes: number;
          storage_path: string;
          updated_at: string;
          updated_by: string | null;
          valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id: string;
          created_at?: string;
          created_by?: string | null;
          file_name: string;
          id?: string;
          kind: string;
          mime_type?: string;
          notes?: string;
          size_bytes?: number;
          storage_path: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_until?: string | null;
        };
        Update: {
          accommodation_id?: string;
          created_at?: string;
          created_by?: string | null;
          file_name?: string;
          id?: string;
          kind?: string;
          mime_type?: string;
          notes?: string;
          size_bytes?: number;
          storage_path?: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "accommodation_documents_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodation_documents_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodation_documents_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      accommodation_photos: {
        Row: {
          accommodation_id: string;
          caption: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          path: string;
          room_type_id: string | null;
          sort_no: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id: string;
          caption?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          path: string;
          room_type_id?: string | null;
          sort_no?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string;
          caption?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          path?: string;
          room_type_id?: string | null;
          sort_no?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "accommodation_photos_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodation_photos_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodation_photos_room_type_id_fkey";
            columns: ["room_type_id"];
            isOneToOne: false;
            referencedRelation: "room_types";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodation_photos_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      accommodation_room_types: {
        Row: {
          accommodation_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          max_adults: number | null;
          max_children: number | null;
          notes: string;
          room_type_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          max_adults?: number | null;
          max_children?: number | null;
          notes?: string;
          room_type_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          max_adults?: number | null;
          max_children?: number | null;
          notes?: string;
          room_type_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "accommodation_room_types_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodation_room_types_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodation_room_types_room_type_id_fkey";
            columns: ["room_type_id"];
            isOneToOne: false;
            referencedRelation: "room_types";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodation_room_types_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      accommodations: {
        Row: {
          address: string;
          amenities: string[];
          check_in_time: string;
          check_out_time: string;
          child_order: string;
          child_policy: NonNullable<Json>;
          code: string;
          commercial_registration: string;
          contract_mode: string;
          cover_path: string;
          cr_key: string | null;
          created_at: string;
          created_by: string | null;
          default_currency: string;
          description: string;
          destination_id: string | null;
          email: string;
          highlights: string;
          id: string;
          intermediary_party_id: string | null;
          is_demo: boolean;
          latitude: number | null;
          longitude: number | null;
          map_url: string;
          name: string;
          name_key: string | null;
          notes: string;
          phone: string;
          rules: string;
          stars: number | null;
          status: string;
          supplier_party_id: string | null;
          tax_id: string;
          tax_key: string | null;
          updated_at: string;
          updated_by: string | null;
          web_extra: NonNullable<Json>;
          weekend_days: number[];
        };
        ComputedFields: never;
        Insert: {
          address?: string;
          amenities?: string[];
          check_in_time?: string;
          check_out_time?: string;
          child_order?: string;
          child_policy?: NonNullable<Json>;
          code: string;
          commercial_registration?: string;
          contract_mode?: string;
          cover_path?: string;
          cr_key?: never;
          created_at?: string;
          created_by?: string | null;
          default_currency?: string;
          description?: string;
          destination_id?: string | null;
          email?: string;
          highlights?: string;
          id?: string;
          intermediary_party_id?: string | null;
          is_demo?: boolean;
          latitude?: number | null;
          longitude?: number | null;
          map_url?: string;
          name: string;
          name_key?: never;
          notes?: string;
          phone?: string;
          rules?: string;
          stars?: number | null;
          status?: string;
          supplier_party_id?: string | null;
          tax_id?: string;
          tax_key?: never;
          updated_at?: string;
          updated_by?: string | null;
          web_extra?: NonNullable<Json>;
          weekend_days?: number[];
        };
        Update: {
          address?: string;
          amenities?: string[];
          check_in_time?: string;
          check_out_time?: string;
          child_order?: string;
          child_policy?: NonNullable<Json>;
          code?: string;
          commercial_registration?: string;
          contract_mode?: string;
          cover_path?: string;
          cr_key?: never;
          created_at?: string;
          created_by?: string | null;
          default_currency?: string;
          description?: string;
          destination_id?: string | null;
          email?: string;
          highlights?: string;
          id?: string;
          intermediary_party_id?: string | null;
          is_demo?: boolean;
          latitude?: number | null;
          longitude?: number | null;
          map_url?: string;
          name?: string;
          name_key?: never;
          notes?: string;
          phone?: string;
          rules?: string;
          stars?: number | null;
          status?: string;
          supplier_party_id?: string | null;
          tax_id?: string;
          tax_key?: never;
          updated_at?: string;
          updated_by?: string | null;
          web_extra?: NonNullable<Json>;
          weekend_days?: number[];
        };
        Relationships: [
          {
            foreignKeyName: "accommodations_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodations_default_currency_fkey";
            columns: ["default_currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "accommodations_destination_id_fkey";
            columns: ["destination_id"];
            isOneToOne: false;
            referencedRelation: "destinations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodations_intermediary_party_id_fkey";
            columns: ["intermediary_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodations_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "accommodations_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      advance_recoveries: {
        Row: {
          advance_id: string;
          amount: number;
          id: string;
          run_id: string;
        };
        ComputedFields: never;
        Insert: {
          advance_id: string;
          amount: number;
          id?: string;
          run_id: string;
        };
        Update: {
          advance_id?: string;
          amount?: number;
          id?: string;
          run_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "advance_recoveries_advance_id_fkey";
            columns: ["advance_id"];
            isOneToOne: false;
            referencedRelation: "staff_advances";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "advance_recoveries_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: false;
            referencedRelation: "payroll_runs";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: number;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: never;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: never;
        };
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      bank_accounts: {
        Row: {
          account_last4: string;
          account_name: string;
          bank_name: string;
          code: string;
          created_at: string;
          currency: string;
          gl_account_id: string | null;
          id: string;
          is_active: boolean;
          opening_balance: number;
          opening_date: string;
          statement_balance: number | null;
          statement_date: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_last4?: string;
          account_name: string;
          bank_name: string;
          code: string;
          created_at?: string;
          currency?: string;
          gl_account_id?: string | null;
          id?: string;
          is_active?: boolean;
          opening_balance?: number;
          opening_date?: string;
          statement_balance?: number | null;
          statement_date?: string | null;
        };
        Update: {
          account_last4?: string;
          account_name?: string;
          bank_name?: string;
          code?: string;
          created_at?: string;
          currency?: string;
          gl_account_id?: string | null;
          id?: string;
          is_active?: boolean;
          opening_balance?: number;
          opening_date?: string;
          statement_balance?: number | null;
          statement_date?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bank_accounts_gl_account_id_fkey";
            columns: ["gl_account_id"];
            isOneToOne: false;
            referencedRelation: "gl_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      bank_imports: {
        Row: {
          added: number;
          cash_account_id: string;
          created_at: string;
          created_by: string | null;
          file_name: string;
          id: string;
          matched: number;
          rows: number;
        };
        ComputedFields: never;
        Insert: {
          added?: number;
          cash_account_id: string;
          created_at?: string;
          created_by?: string | null;
          file_name?: string;
          id?: string;
          matched?: number;
          rows?: number;
        };
        Update: {
          added?: number;
          cash_account_id?: string;
          created_at?: string;
          created_by?: string | null;
          file_name?: string;
          id?: string;
          matched?: number;
          rows?: number;
        };
        Relationships: [
          {
            foreignKeyName: "bank_imports_cash_account_id_fkey";
            columns: ["cash_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      bank_statement_lines: {
        Row: {
          amount: number;
          balance: number | null;
          cash_account_id: string;
          created_at: string;
          description: string;
          id: string;
          import_id: string;
          line_date: string;
          match_kind: string;
          matched_at: string | null;
          matched_by: string | null;
          movement_id: string | null;
          note: string;
          reference: string;
          row_key: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          balance?: number | null;
          cash_account_id: string;
          created_at?: string;
          description?: string;
          id?: string;
          import_id: string;
          line_date: string;
          match_kind?: string;
          matched_at?: string | null;
          matched_by?: string | null;
          movement_id?: string | null;
          note?: string;
          reference?: string;
          row_key: string;
          status?: string;
        };
        Update: {
          amount?: number;
          balance?: number | null;
          cash_account_id?: string;
          created_at?: string;
          description?: string;
          id?: string;
          import_id?: string;
          line_date?: string;
          match_kind?: string;
          matched_at?: string | null;
          matched_by?: string | null;
          movement_id?: string | null;
          note?: string;
          reference?: string;
          row_key?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bank_statement_lines_cash_account_id_fkey";
            columns: ["cash_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bank_statement_lines_import_id_fkey";
            columns: ["import_id"];
            isOneToOne: false;
            referencedRelation: "bank_imports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bank_statement_lines_movement_id_fkey";
            columns: ["movement_id"];
            isOneToOne: true;
            referencedRelation: "fin_cash_movements";
            referencedColumns: ["id"];
          },
        ];
      };
      bank_transactions: {
        Row: {
          amount: number;
          bank_account_id: string;
          booking_id: string | null;
          client_id: string | null;
          created_at: string;
          created_by: string | null;
          description: string;
          direction: Database["public"]["Enums"]["bank_direction"];
          external_ref: string;
          hotel_id: string | null;
          id: string;
          idempotency_key: string;
          is_reconciled: boolean;
          payment_id: string | null;
          ref: string;
          transfer_group: string | null;
          txn_date: string;
          txn_type: Database["public"]["Enums"]["bank_txn_type"];
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          bank_account_id: string;
          booking_id?: string | null;
          client_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          direction: Database["public"]["Enums"]["bank_direction"];
          external_ref?: string;
          hotel_id?: string | null;
          id?: string;
          idempotency_key: string;
          is_reconciled?: boolean;
          payment_id?: string | null;
          ref: string;
          transfer_group?: string | null;
          txn_date: string;
          txn_type: Database["public"]["Enums"]["bank_txn_type"];
        };
        Update: {
          amount?: number;
          bank_account_id?: string;
          booking_id?: string | null;
          client_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          direction?: Database["public"]["Enums"]["bank_direction"];
          external_ref?: string;
          hotel_id?: string | null;
          id?: string;
          idempotency_key?: string;
          is_reconciled?: boolean;
          payment_id?: string | null;
          ref?: string;
          transfer_group?: string | null;
          txn_date?: string;
          txn_type?: Database["public"]["Enums"]["bank_txn_type"];
        };
        Relationships: [
          {
            foreignKeyName: "bank_transactions_bank_account_id_fkey";
            columns: ["bank_account_id"];
            isOneToOne: false;
            referencedRelation: "bank_account_balances";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bank_transactions_bank_account_id_fkey";
            columns: ["bank_account_id"];
            isOneToOne: false;
            referencedRelation: "bank_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bank_transactions_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bank_transactions_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "client_balances";
            referencedColumns: ["client_id"];
          },
          {
            foreignKeyName: "bank_transactions_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bank_transactions_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bank_transactions_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotel_balances";
            referencedColumns: ["hotel_id"];
          },
          {
            foreignKeyName: "bank_transactions_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bank_transactions_payment_id_fkey";
            columns: ["payment_id"];
            isOneToOne: false;
            referencedRelation: "payments";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_change_requests: {
        Row: {
          booking_id: string;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string | null;
          id: string;
          new_check_in: string;
          new_check_out: string;
          new_rate_id: string;
          new_total_cost: number;
          new_total_sell: number;
          new_unit_sell_price: number;
          new_units: number;
          old_check_in: string;
          old_check_out: string;
          old_rate_id: string;
          old_total_cost: number;
          old_total_sell: number;
          reason: string;
          requested_by: string;
          status: Database["public"]["Enums"]["change_status"];
        };
        ComputedFields: never;
        Insert: {
          booking_id: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          id?: string;
          new_check_in: string;
          new_check_out: string;
          new_rate_id: string;
          new_total_cost: number;
          new_total_sell: number;
          new_unit_sell_price: number;
          new_units: number;
          old_check_in: string;
          old_check_out: string;
          old_rate_id: string;
          old_total_cost: number;
          old_total_sell: number;
          reason: string;
          requested_by: string;
          status?: Database["public"]["Enums"]["change_status"];
        };
        Update: {
          booking_id?: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          id?: string;
          new_check_in?: string;
          new_check_out?: string;
          new_rate_id?: string;
          new_total_cost?: number;
          new_total_sell?: number;
          new_unit_sell_price?: number;
          new_units?: number;
          old_check_in?: string;
          old_check_out?: string;
          old_rate_id?: string;
          old_total_cost?: number;
          old_total_sell?: number;
          reason?: string;
          requested_by?: string;
          status?: Database["public"]["Enums"]["change_status"];
        };
        Relationships: [
          {
            foreignKeyName: "booking_change_requests_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_change_requests_decided_by_fkey";
            columns: ["decided_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_change_requests_new_rate_id_fkey";
            columns: ["new_rate_id"];
            isOneToOne: false;
            referencedRelation: "hotel_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_change_requests_old_rate_id_fkey";
            columns: ["old_rate_id"];
            isOneToOne: false;
            referencedRelation: "hotel_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_change_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_comments: {
        Row: {
          author_id: string;
          body: string;
          created_at: string;
          deleted_at: string | null;
          deleted_by: string | null;
          files: NonNullable<Json>;
          id: string;
          mentions: string[];
          reservation_id: string;
        };
        ComputedFields: never;
        Insert: {
          author_id: string;
          body?: string;
          created_at?: string;
          deleted_at?: string | null;
          deleted_by?: string | null;
          files?: NonNullable<Json>;
          id?: string;
          mentions?: string[];
          reservation_id: string;
        };
        Update: {
          author_id?: string;
          body?: string;
          created_at?: string;
          deleted_at?: string | null;
          deleted_by?: string | null;
          files?: NonNullable<Json>;
          id?: string;
          mentions?: string[];
          reservation_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "booking_comments_author_id_fkey";
            columns: ["author_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_comments_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_events: {
        Row: {
          action: string;
          actor_id: string | null;
          booking_id: string;
          comment: string;
          created_at: string;
          details: NonNullable<Json>;
          id: number;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          booking_id: string;
          comment?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          id?: never;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          booking_id?: string;
          comment?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          id?: never;
        };
        Relationships: [
          {
            foreignKeyName: "booking_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_events_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_followers: {
        Row: {
          created_at: string;
          reservation_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          reservation_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          reservation_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "booking_followers_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_followers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_group_adds: {
        Row: {
          created_at: string;
          created_by: string | null;
          group_id: string;
          idem_key: string;
          result: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          group_id: string;
          idem_key: string;
          result?: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          group_id?: string;
          idem_key?: string;
          result?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "booking_group_adds_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "booking_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_groups: {
        Row: {
          created_at: string;
          created_by: string | null;
          customer_party_id: string;
          id: string;
          idem_key: string;
          passengers: number;
          result: NonNullable<Json>;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          customer_party_id: string;
          id?: string;
          idem_key: string;
          passengers?: number;
          result?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          customer_party_id?: string;
          id?: string;
          idem_key?: string;
          passengers?: number;
          result?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "booking_groups_customer_party_id_fkey";
            columns: ["customer_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_overpaid: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          note: string;
          party_id: string;
          reason: string;
          refund_amount: number | null;
          request_id: string | null;
          reservation_id: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          note?: string;
          party_id: string;
          reason?: string;
          refund_amount?: number | null;
          request_id?: string | null;
          reservation_id: string;
          status?: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          note?: string;
          party_id?: string;
          reason?: string;
          refund_amount?: number | null;
          request_id?: string | null;
          reservation_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "booking_overpaid_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_overpaid_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_pay_keys: {
        Row: {
          created_at: string;
          created_by: string | null;
          idem_key: string;
          reservation_id: string;
          result: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          idem_key: string;
          reservation_id: string;
          result?: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          idem_key?: string;
          reservation_id?: string;
          result?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "booking_pay_keys_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      bookings: {
        Row: {
          adults: number;
          below_min_requested: boolean;
          cancel_reason: string | null;
          cancelled_at: string | null;
          check_in: string;
          check_out: string;
          children: number;
          client_id: string;
          created_at: string;
          credit_amount: number;
          credit_override_approved_at: string | null;
          credit_override_approved_by: string | null;
          currency: string;
          deposit_required: number;
          discount: number;
          expected_payment_method: Database["public"]["Enums"]["payment_method"] | null;
          finance_reviewed_at: string | null;
          finance_reviewed_by: string | null;
          gross_profit: number | null;
          guest_names: string;
          hotel_confirmation_path: string | null;
          hotel_confirmation_ref: string | null;
          hotel_confirmed_at: string | null;
          hotel_confirmed_by: string | null;
          hotel_id: string;
          id: string;
          internal_notes: string;
          meal_plan: string;
          nights: number | null;
          payment_due_date: string | null;
          payment_status: Database["public"]["Enums"]["payment_status"];
          prepaid_amount: number;
          price_exception_approved_at: string | null;
          price_exception_approved_by: string | null;
          price_exception_reason: string;
          price_request_id: string | null;
          pricing_unit: Database["public"]["Enums"]["pricing_unit"];
          rate_id: string;
          ref: string;
          reservation_assignee: string | null;
          reservation_status: Database["public"]["Enums"]["reservation_status"];
          revenue_recognized_at: string | null;
          room_type: string;
          rooms: number;
          sales_employee_id: string;
          sales_status: Database["public"]["Enums"]["sales_status"];
          special_requests: string;
          submitted_at: string | null;
          total_cost: number;
          total_sell: number;
          unit_cost: number;
          unit_extra: number;
          unit_min_price: number;
          unit_sell_price: number;
          units: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          adults: number;
          below_min_requested?: boolean;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          check_in: string;
          check_out: string;
          children?: number;
          client_id: string;
          created_at?: string;
          credit_amount?: number;
          credit_override_approved_at?: string | null;
          credit_override_approved_by?: string | null;
          currency?: string;
          deposit_required?: number;
          discount?: number;
          expected_payment_method?: Database["public"]["Enums"]["payment_method"] | null;
          finance_reviewed_at?: string | null;
          finance_reviewed_by?: string | null;
          gross_profit?: never;
          guest_names?: string;
          hotel_confirmation_path?: string | null;
          hotel_confirmation_ref?: string | null;
          hotel_confirmed_at?: string | null;
          hotel_confirmed_by?: string | null;
          hotel_id: string;
          id?: string;
          internal_notes?: string;
          meal_plan: string;
          nights?: never;
          payment_due_date?: string | null;
          payment_status?: Database["public"]["Enums"]["payment_status"];
          prepaid_amount?: number;
          price_exception_approved_at?: string | null;
          price_exception_approved_by?: string | null;
          price_exception_reason?: string;
          price_request_id?: string | null;
          pricing_unit: Database["public"]["Enums"]["pricing_unit"];
          rate_id: string;
          ref: string;
          reservation_assignee?: string | null;
          reservation_status?: Database["public"]["Enums"]["reservation_status"];
          revenue_recognized_at?: string | null;
          room_type: string;
          rooms: number;
          sales_employee_id: string;
          sales_status?: Database["public"]["Enums"]["sales_status"];
          special_requests?: string;
          submitted_at?: string | null;
          total_cost: number;
          total_sell: number;
          unit_cost: number;
          unit_extra?: number;
          unit_min_price: number;
          unit_sell_price: number;
          units: number;
          updated_at?: string;
        };
        Update: {
          adults?: number;
          below_min_requested?: boolean;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          check_in?: string;
          check_out?: string;
          children?: number;
          client_id?: string;
          created_at?: string;
          credit_amount?: number;
          credit_override_approved_at?: string | null;
          credit_override_approved_by?: string | null;
          currency?: string;
          deposit_required?: number;
          discount?: number;
          expected_payment_method?: Database["public"]["Enums"]["payment_method"] | null;
          finance_reviewed_at?: string | null;
          finance_reviewed_by?: string | null;
          gross_profit?: never;
          guest_names?: string;
          hotel_confirmation_path?: string | null;
          hotel_confirmation_ref?: string | null;
          hotel_confirmed_at?: string | null;
          hotel_confirmed_by?: string | null;
          hotel_id?: string;
          id?: string;
          internal_notes?: string;
          meal_plan?: string;
          nights?: never;
          payment_due_date?: string | null;
          payment_status?: Database["public"]["Enums"]["payment_status"];
          prepaid_amount?: number;
          price_exception_approved_at?: string | null;
          price_exception_approved_by?: string | null;
          price_exception_reason?: string;
          price_request_id?: string | null;
          pricing_unit?: Database["public"]["Enums"]["pricing_unit"];
          rate_id?: string;
          ref?: string;
          reservation_assignee?: string | null;
          reservation_status?: Database["public"]["Enums"]["reservation_status"];
          revenue_recognized_at?: string | null;
          room_type?: string;
          rooms?: number;
          sales_employee_id?: string;
          sales_status?: Database["public"]["Enums"]["sales_status"];
          special_requests?: string;
          submitted_at?: string | null;
          total_cost?: number;
          total_sell?: number;
          unit_cost?: number;
          unit_extra?: number;
          unit_min_price?: number;
          unit_sell_price?: number;
          units?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bookings_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "client_balances";
            referencedColumns: ["client_id"];
          },
          {
            foreignKeyName: "bookings_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_credit_override_approved_by_fkey";
            columns: ["credit_override_approved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_finance_reviewed_by_fkey";
            columns: ["finance_reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_hotel_confirmed_by_fkey";
            columns: ["hotel_confirmed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotel_balances";
            referencedColumns: ["hotel_id"];
          },
          {
            foreignKeyName: "bookings_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_price_exception_approved_by_fkey";
            columns: ["price_exception_approved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_price_request_id_fkey";
            columns: ["price_request_id"];
            isOneToOne: false;
            referencedRelation: "price_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_rate_id_fkey";
            columns: ["rate_id"];
            isOneToOne: false;
            referencedRelation: "hotel_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_reservation_assignee_fkey";
            columns: ["reservation_assignee"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_sales_employee_id_fkey";
            columns: ["sales_employee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      budget_events: {
        Row: {
          created_at: string;
          created_by: string | null;
          event: string;
          id: string;
          note: string;
          total: number | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          event: string;
          id?: string;
          note?: string;
          total?: number | null;
          year: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          event?: string;
          id?: string;
          note?: string;
          total?: number | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "budget_events_year_fkey";
            columns: ["year"];
            isOneToOne: false;
            referencedRelation: "budgets";
            referencedColumns: ["year"];
          },
        ];
      };
      budget_lines: {
        Row: {
          account_id: string;
          amount: number;
          month: number;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          amount?: number;
          month: number;
          year: number;
        };
        Update: {
          account_id?: string;
          amount?: number;
          month?: number;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "budget_lines_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "ledger_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "budget_lines_year_fkey";
            columns: ["year"];
            isOneToOne: false;
            referencedRelation: "budgets";
            referencedColumns: ["year"];
          },
        ];
      };
      budgets: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          notes: string;
          status: string;
          updated_at: string;
          updated_by: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          notes?: string;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          year: number;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          notes?: string;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      cancellation_settlements: {
        Row: {
          cost: number | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          decided_at: string | null;
          decided_by: string | null;
          note: string;
          paid: number;
          proposed_customer_fee: number;
          proposed_supplier_fee: number;
          reason: string;
          refund_amount: number | null;
          request_id: string | null;
          reservation_id: string;
          sell: number | null;
          status: string;
          supplier_paid: number;
          way: string | null;
        };
        ComputedFields: never;
        Insert: {
          cost?: number | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          decided_at?: string | null;
          decided_by?: string | null;
          note?: string;
          paid?: number;
          proposed_customer_fee?: number;
          proposed_supplier_fee?: number;
          reason?: string;
          refund_amount?: number | null;
          request_id?: string | null;
          reservation_id: string;
          sell?: number | null;
          status?: string;
          supplier_paid?: number;
          way?: string | null;
        };
        Update: {
          cost?: number | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          note?: string;
          paid?: number;
          proposed_customer_fee?: number;
          proposed_supplier_fee?: number;
          reason?: string;
          refund_amount?: number | null;
          request_id?: string | null;
          reservation_id?: string;
          sell?: number | null;
          status?: string;
          supplier_paid?: number;
          way?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "cancellation_settlements_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: true;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      cash_accounts: {
        Row: {
          account_number: string;
          bank_name: string;
          close_reason: string;
          closed_at: string | null;
          closed_by: string | null;
          code: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          custodian_id: string | null;
          holder_name: string;
          iban: string;
          id: string;
          is_active: boolean;
          is_demo: boolean;
          kind: string;
          name: string;
          name_key: string | null;
          notes: string;
          partner_loan: boolean;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_number?: string;
          bank_name?: string;
          close_reason?: string;
          closed_at?: string | null;
          closed_by?: string | null;
          code: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          custodian_id?: string | null;
          holder_name?: string;
          iban?: string;
          id?: string;
          is_active?: boolean;
          is_demo?: boolean;
          kind: string;
          name: string;
          name_key?: never;
          notes?: string;
          partner_loan?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          account_number?: string;
          bank_name?: string;
          close_reason?: string;
          closed_at?: string | null;
          closed_by?: string | null;
          code?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          custodian_id?: string | null;
          holder_name?: string;
          iban?: string;
          id?: string;
          is_active?: boolean;
          is_demo?: boolean;
          kind?: string;
          name?: string;
          name_key?: never;
          notes?: string;
          partner_loan?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "cash_accounts_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cash_accounts_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cash_accounts_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "cash_accounts_custodian_id_fkey";
            columns: ["custodian_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cash_accounts_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_members: {
        Row: {
          is_admin: boolean;
          joined_at: string;
          room_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          is_admin?: boolean;
          joined_at?: string;
          room_id: string;
          user_id: string;
        };
        Update: {
          is_admin?: boolean;
          joined_at?: string;
          room_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_members_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "chat_rooms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_messages: {
        Row: {
          author_id: string;
          body: string;
          created_at: string;
          deleted_at: string | null;
          deleted_by: string | null;
          files: NonNullable<Json>;
          id: string;
          mentions: string[];
          room_id: string;
        };
        ComputedFields: never;
        Insert: {
          author_id: string;
          body?: string;
          created_at?: string;
          deleted_at?: string | null;
          deleted_by?: string | null;
          files?: NonNullable<Json>;
          id?: string;
          mentions?: string[];
          room_id: string;
        };
        Update: {
          author_id?: string;
          body?: string;
          created_at?: string;
          deleted_at?: string | null;
          deleted_by?: string | null;
          files?: NonNullable<Json>;
          id?: string;
          mentions?: string[];
          room_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_messages_author_id_fkey";
            columns: ["author_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_messages_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "chat_rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_reads: {
        Row: {
          last_read_at: string;
          room_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          last_read_at?: string;
          room_id: string;
          user_id: string;
        };
        Update: {
          last_read_at?: string;
          room_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_reads_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "chat_rooms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_reads_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_rooms: {
        Row: {
          access: string;
          created_at: string;
          created_by: string | null;
          direct_key: string | null;
          id: string;
          kind: string;
          last_message_at: string | null;
          name: string;
          roles: string[];
        };
        ComputedFields: never;
        Insert: {
          access?: string;
          created_at?: string;
          created_by?: string | null;
          direct_key?: string | null;
          id?: string;
          kind: string;
          last_message_at?: string | null;
          name?: string;
          roles?: string[];
        };
        Update: {
          access?: string;
          created_at?: string;
          created_by?: string | null;
          direct_key?: string | null;
          id?: string;
          kind?: string;
          last_message_at?: string | null;
          name?: string;
          roles?: string[];
        };
        Relationships: [];
      };
      checkin_exception_requests: {
        Row: {
          collected: number | null;
          currency: string | null;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string;
          id: string;
          marks: Json | null;
          note: string;
          reason: string;
          requested_at: string;
          requested_by: string | null;
          reservation_id: string;
          result: string;
          short: number | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          collected?: number | null;
          currency?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          id?: string;
          marks?: Json | null;
          note?: string;
          reason: string;
          requested_at?: string;
          requested_by?: string | null;
          reservation_id: string;
          result?: string;
          short?: number | null;
          status?: string;
        };
        Update: {
          collected?: number | null;
          currency?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          id?: string;
          marks?: Json | null;
          note?: string;
          reason?: string;
          requested_at?: string;
          requested_by?: string | null;
          reservation_id?: string;
          result?: string;
          short?: number | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "checkin_exception_requests_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      checkin_exceptions: {
        Row: {
          granted_at: string;
          granted_by: string;
          id: string;
          reason: string;
          reservation_id: string;
          revoke_note: string;
          revoked_at: string | null;
          revoked_by: string | null;
          room_type_id: string | null;
          unit_idx: number | null;
        };
        ComputedFields: never;
        Insert: {
          granted_at?: string;
          granted_by: string;
          id?: string;
          reason: string;
          reservation_id: string;
          revoke_note?: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
          room_type_id?: string | null;
          unit_idx?: number | null;
        };
        Update: {
          granted_at?: string;
          granted_by?: string;
          id?: string;
          reason?: string;
          reservation_id?: string;
          revoke_note?: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
          room_type_id?: string | null;
          unit_idx?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "checkin_exceptions_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      cheque_books: {
        Row: {
          account_id: string;
          closed_note: string | null;
          created_at: string;
          created_by: string | null;
          digits: number;
          first_no: number;
          id: string;
          last_no: number;
          note: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          closed_note?: string | null;
          created_at?: string;
          created_by?: string | null;
          digits?: number;
          first_no: number;
          id?: string;
          last_no: number;
          note?: string;
          status?: string;
        };
        Update: {
          account_id?: string;
          closed_note?: string | null;
          created_at?: string;
          created_by?: string | null;
          digits?: number;
          first_no?: number;
          id?: string;
          last_no?: number;
          note?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cheque_books_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      cheque_leaf_voids: {
        Row: {
          at: string;
          book_id: string;
          by_user: string | null;
          id: string;
          leaf: number;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          at?: string;
          book_id: string;
          by_user?: string | null;
          id?: string;
          leaf: number;
          reason: string;
        };
        Update: {
          at?: string;
          book_id?: string;
          by_user?: string | null;
          id?: string;
          leaf?: number;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cheque_leaf_voids_book_id_fkey";
            columns: ["book_id"];
            isOneToOne: false;
            referencedRelation: "cheque_books";
            referencedColumns: ["id"];
          },
        ];
      };
      client_ledger: {
        Row: {
          amount: number;
          bank_txn_id: string | null;
          booking_id: string | null;
          client_id: string;
          created_at: string;
          created_by: string | null;
          description: string;
          entry_date: string;
          entry_type: Database["public"]["Enums"]["client_entry_type"];
          id: number;
          idempotency_key: string;
          payment_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          bank_txn_id?: string | null;
          booking_id?: string | null;
          client_id: string;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          entry_date?: string;
          entry_type: Database["public"]["Enums"]["client_entry_type"];
          id?: never;
          idempotency_key: string;
          payment_id?: string | null;
        };
        Update: {
          amount?: number;
          bank_txn_id?: string | null;
          booking_id?: string | null;
          client_id?: string;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          entry_date?: string;
          entry_type?: Database["public"]["Enums"]["client_entry_type"];
          id?: never;
          idempotency_key?: string;
          payment_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "client_ledger_bank_txn_id_fkey";
            columns: ["bank_txn_id"];
            isOneToOne: false;
            referencedRelation: "bank_transactions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_ledger_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_ledger_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "client_balances";
            referencedColumns: ["client_id"];
          },
          {
            foreignKeyName: "client_ledger_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_ledger_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_ledger_payment_id_fkey";
            columns: ["payment_id"];
            isOneToOne: false;
            referencedRelation: "payments";
            referencedColumns: ["id"];
          },
        ];
      };
      clients: {
        Row: {
          account_manager_id: string | null;
          billing_address: string;
          client_type: Database["public"]["Enums"]["client_type"];
          code: string;
          contact_name: string;
          created_at: string;
          created_by: string | null;
          credit_limit: number;
          email: string;
          id: string;
          name: string;
          notes: string;
          payment_terms_days: number;
          phone: string;
          registration_no: string;
          status: Database["public"]["Enums"]["record_status"];
          tax_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account_manager_id?: string | null;
          billing_address?: string;
          client_type?: Database["public"]["Enums"]["client_type"];
          code: string;
          contact_name?: string;
          created_at?: string;
          created_by?: string | null;
          credit_limit?: number;
          email?: string;
          id?: string;
          name: string;
          notes?: string;
          payment_terms_days?: number;
          phone?: string;
          registration_no?: string;
          status?: Database["public"]["Enums"]["record_status"];
          tax_id?: string;
          updated_at?: string;
        };
        Update: {
          account_manager_id?: string | null;
          billing_address?: string;
          client_type?: Database["public"]["Enums"]["client_type"];
          code?: string;
          contact_name?: string;
          created_at?: string;
          created_by?: string | null;
          credit_limit?: number;
          email?: string;
          id?: string;
          name?: string;
          notes?: string;
          payment_terms_days?: number;
          phone?: string;
          registration_no?: string;
          status?: Database["public"]["Enums"]["record_status"];
          tax_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clients_account_manager_id_fkey";
            columns: ["account_manager_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "clients_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      collection_notes: {
        Row: {
          amount: number | null;
          created_at: string;
          created_by: string | null;
          currency: string | null;
          id: string;
          kind: string;
          note: string;
          party_id: string;
          promised_date: string | null;
          refs: string[];
        };
        ComputedFields: never;
        Insert: {
          amount?: number | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string | null;
          id?: string;
          kind: string;
          note?: string;
          party_id: string;
          promised_date?: string | null;
          refs?: string[];
        };
        Update: {
          amount?: number | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string | null;
          id?: string;
          kind?: string;
          note?: string;
          party_id?: string;
          promised_date?: string | null;
          refs?: string[];
        };
        Relationships: [
          {
            foreignKeyName: "collection_notes_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      commission_items: {
        Row: {
          amount: number;
          currency: string;
          earned_on: string;
          fx: number;
          id: string;
          profit: number;
          rate_pct: number;
          reservation_id: string;
          run_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          currency: string;
          earned_on: string;
          fx: number;
          id?: string;
          profit: number;
          rate_pct: number;
          reservation_id: string;
          run_id: string;
          user_id: string;
        };
        Update: {
          amount?: number;
          currency?: string;
          earned_on?: string;
          fx?: number;
          id?: string;
          profit?: number;
          rate_pct?: number;
          reservation_id?: string;
          run_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "commission_items_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "commission_items_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: false;
            referencedRelation: "payroll_runs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "commission_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      company_profile: {
        Row: {
          address: string;
          bank_details: NonNullable<Json>;
          brand_color: string;
          commercial_registration: string;
          created_at: string;
          created_by: string | null;
          email: string;
          id: boolean;
          invoice_notes: string;
          legal_name: string;
          logo_path: string | null;
          name: string;
          name_en: string;
          phone: string;
          receipt_notes: string;
          tagline: string;
          tax_id: string;
          tourism_license: string;
          updated_at: string;
          updated_by: string | null;
          voucher_notes: string;
          website: string;
          whatsapp: string;
          wht_notice: Json;
        };
        ComputedFields: never;
        Insert: {
          address?: string;
          bank_details?: NonNullable<Json>;
          brand_color?: string;
          commercial_registration?: string;
          created_at?: string;
          created_by?: string | null;
          email?: string;
          id?: boolean;
          invoice_notes?: string;
          legal_name?: string;
          logo_path?: string | null;
          name?: string;
          name_en?: string;
          phone?: string;
          receipt_notes?: string;
          tagline?: string;
          tax_id?: string;
          tourism_license?: string;
          updated_at?: string;
          updated_by?: string | null;
          voucher_notes?: string;
          website?: string;
          whatsapp?: string;
          wht_notice?: Json;
        };
        Update: {
          address?: string;
          bank_details?: NonNullable<Json>;
          brand_color?: string;
          commercial_registration?: string;
          created_at?: string;
          created_by?: string | null;
          email?: string;
          id?: boolean;
          invoice_notes?: string;
          legal_name?: string;
          logo_path?: string | null;
          name?: string;
          name_en?: string;
          phone?: string;
          receipt_notes?: string;
          tagline?: string;
          tax_id?: string;
          tourism_license?: string;
          updated_at?: string;
          updated_by?: string | null;
          voucher_notes?: string;
          website?: string;
          whatsapp?: string;
          wht_notice?: Json;
        };
        Relationships: [];
      };
      company_settings: {
        Row: {
          address: string;
          base_currency: string;
          commercial_registration: string;
          company_name: string;
          email: string;
          id: number;
          immediate_followup: boolean;
          invoice_footer: string;
          legal_name: string;
          logo_url: string | null;
          phone: string;
          revenue_recognition: string;
          tax_id: string;
          updated_at: string;
          updated_by: string | null;
          website: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string;
          base_currency?: string;
          commercial_registration?: string;
          company_name?: string;
          email?: string;
          id?: number;
          immediate_followup?: boolean;
          invoice_footer?: string;
          legal_name?: string;
          logo_url?: string | null;
          phone?: string;
          revenue_recognition?: string;
          tax_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          website?: string;
        };
        Update: {
          address?: string;
          base_currency?: string;
          commercial_registration?: string;
          company_name?: string;
          email?: string;
          id?: number;
          immediate_followup?: boolean;
          invoice_footer?: string;
          legal_name?: string;
          logo_url?: string | null;
          phone?: string;
          revenue_recognition?: string;
          tax_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          website?: string;
        };
        Relationships: [
          {
            foreignKeyName: "company_settings_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      cost_centers: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          kind: string;
          name: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          kind?: string;
          name: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          kind?: string;
          name?: string;
        };
        Relationships: [];
      };
      crm_activities: {
        Row: {
          created_at: string;
          id: string;
          kind: string;
          lead_id: string;
          next_call_at: string | null;
          note: string;
          outcome: string;
          stage_from: string | null;
          stage_to: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          kind: string;
          lead_id: string;
          next_call_at?: string | null;
          note?: string;
          outcome?: string;
          stage_from?: string | null;
          stage_to?: string | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: string;
          lead_id?: string;
          next_call_at?: string | null;
          note?: string;
          outcome?: string;
          stage_from?: string | null;
          stage_to?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "crm_activities_lead_id_fkey";
            columns: ["lead_id"];
            isOneToOne: false;
            referencedRelation: "crm_leads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "crm_activities_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      crm_leads: {
        Row: {
          address: string;
          calls: number;
          city: string;
          company: string;
          contact_job: string;
          contact_name: string;
          created_at: string;
          created_by: string | null;
          email: string;
          id: string;
          import_batch: string | null;
          interest: string;
          kind: string;
          last_call_at: string | null;
          last_outcome: string;
          lost_at: string | null;
          lost_reason: string;
          name_key: string;
          next_call_at: string | null;
          notes: string;
          owner_id: string | null;
          party_id: string | null;
          phone: string;
          phone_key: string;
          phone2: string;
          source: string;
          stage: string;
          updated_at: string;
          updated_by: string | null;
          won_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string;
          calls?: number;
          city?: string;
          company: string;
          contact_job?: string;
          contact_name?: string;
          created_at?: string;
          created_by?: string | null;
          email?: string;
          id?: string;
          import_batch?: string | null;
          interest?: string;
          kind?: string;
          last_call_at?: string | null;
          last_outcome?: string;
          lost_at?: string | null;
          lost_reason?: string;
          name_key?: string;
          next_call_at?: string | null;
          notes?: string;
          owner_id?: string | null;
          party_id?: string | null;
          phone?: string;
          phone_key?: string;
          phone2?: string;
          source?: string;
          stage?: string;
          updated_at?: string;
          updated_by?: string | null;
          won_at?: string | null;
        };
        Update: {
          address?: string;
          calls?: number;
          city?: string;
          company?: string;
          contact_job?: string;
          contact_name?: string;
          created_at?: string;
          created_by?: string | null;
          email?: string;
          id?: string;
          import_batch?: string | null;
          interest?: string;
          kind?: string;
          last_call_at?: string | null;
          last_outcome?: string;
          lost_at?: string | null;
          lost_reason?: string;
          name_key?: string;
          next_call_at?: string | null;
          notes?: string;
          owner_id?: string | null;
          party_id?: string | null;
          phone?: string;
          phone_key?: string;
          phone2?: string;
          source?: string;
          stage?: string;
          updated_at?: string;
          updated_by?: string | null;
          won_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "crm_leads_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "crm_leads_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      currencies: {
        Row: {
          code: string;
          created_at: string;
          created_by: string | null;
          decimals: number;
          is_active: boolean;
          name_ar: string;
          sort_order: number;
          symbol: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          created_by?: string | null;
          decimals?: number;
          is_active?: boolean;
          name_ar: string;
          sort_order?: number;
          symbol?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          code?: string;
          created_at?: string;
          created_by?: string | null;
          decimals?: number;
          is_active?: boolean;
          name_ar?: string;
          sort_order?: number;
          symbol?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "currencies_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "currencies_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      cust_wht_entries: {
        Row: {
          amount: number;
          base: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          doc_date: string;
          document_id: string;
          gross: number;
          id: string;
          idempotency_key: string;
          notice_marked_at: string | null;
          notice_marked_by: string | null;
          notice_path: string;
          notice_received: boolean;
          pair_document_id: string;
          party_id: string;
          rate: number;
          reservation_id: string;
          vat_inclusive: boolean;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          base: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          doc_date: string;
          document_id: string;
          gross: number;
          id?: string;
          idempotency_key: string;
          notice_marked_at?: string | null;
          notice_marked_by?: string | null;
          notice_path?: string;
          notice_received?: boolean;
          pair_document_id: string;
          party_id: string;
          rate: number;
          reservation_id: string;
          vat_inclusive?: boolean;
        };
        Update: {
          amount?: number;
          base?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          doc_date?: string;
          document_id?: string;
          gross?: number;
          id?: string;
          idempotency_key?: string;
          notice_marked_at?: string | null;
          notice_marked_by?: string | null;
          notice_path?: string;
          notice_received?: boolean;
          pair_document_id?: string;
          party_id?: string;
          rate?: number;
          reservation_id?: string;
          vat_inclusive?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "cust_wht_entries_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cust_wht_entries_pair_document_id_fkey";
            columns: ["pair_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cust_wht_entries_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cust_wht_entries_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      custody_events: {
        Row: {
          action: string;
          actor_id: string | null;
          at: string;
          custody_id: string;
          details: NonNullable<Json>;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          at?: string;
          custody_id: string;
          details?: NonNullable<Json>;
          id?: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          at?: string;
          custody_id?: string;
          details?: NonNullable<Json>;
          id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "custody_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "custody_events_custody_id_fkey";
            columns: ["custody_id"];
            isOneToOne: false;
            referencedRelation: "staff_custodies";
            referencedColumns: ["id"];
          },
        ];
      };
      custody_items: {
        Row: {
          amount: number;
          cash_account_id: string | null;
          category: string;
          created_at: string;
          created_by: string | null;
          custody_id: string;
          description: string;
          document_id: string | null;
          entry_id: string | null;
          id: string;
          item_date: string;
          kind: string;
          no_receipt_reason: string;
          receipt_path: string;
          review_note: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          cash_account_id?: string | null;
          category?: string;
          created_at?: string;
          created_by?: string | null;
          custody_id: string;
          description?: string;
          document_id?: string | null;
          entry_id?: string | null;
          id?: string;
          item_date: string;
          kind: string;
          no_receipt_reason?: string;
          receipt_path?: string;
          review_note?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
        };
        Update: {
          amount?: number;
          cash_account_id?: string | null;
          category?: string;
          created_at?: string;
          created_by?: string | null;
          custody_id?: string;
          description?: string;
          document_id?: string | null;
          entry_id?: string | null;
          id?: string;
          item_date?: string;
          kind?: string;
          no_receipt_reason?: string;
          receipt_path?: string;
          review_note?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "custody_items_cash_account_id_fkey";
            columns: ["cash_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "custody_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "custody_items_custody_id_fkey";
            columns: ["custody_id"];
            isOneToOne: false;
            referencedRelation: "staff_custodies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "custody_items_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "custody_items_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_cheque_batches: {
        Row: {
          confirmed_at: string | null;
          confirmed_by: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          id: string;
          note: string;
          party_id: string;
          plan_note: string;
          plan_status: string;
          reservation_id: string | null;
          rest_date: string | null;
          rest_way: string | null;
        };
        ComputedFields: never;
        Insert: {
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          id?: string;
          note?: string;
          party_id: string;
          plan_note?: string;
          plan_status?: string;
          reservation_id?: string | null;
          rest_date?: string | null;
          rest_way?: string | null;
        };
        Update: {
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          note?: string;
          party_id?: string;
          plan_note?: string;
          plan_status?: string;
          reservation_id?: string | null;
          rest_date?: string | null;
          rest_way?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "customer_cheque_batches_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_cheque_batches_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_cheque_events: {
        Row: {
          actor: string | null;
          at: string;
          cheque_id: string;
          details: NonNullable<Json>;
          event: string;
          id: number;
          note: string;
        };
        ComputedFields: never;
        Insert: {
          actor?: string | null;
          at?: string;
          cheque_id: string;
          details?: NonNullable<Json>;
          event: string;
          id?: never;
          note?: string;
        };
        Update: {
          actor?: string | null;
          at?: string;
          cheque_id?: string;
          details?: NonNullable<Json>;
          event?: string;
          id?: never;
          note?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_cheque_events_cheque_id_fkey";
            columns: ["cheque_id"];
            isOneToOne: false;
            referencedRelation: "customer_cheques";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_cheque_plans: {
        Row: {
          anchor: string;
          currency: string;
          debt_plan_id: string | null;
          inst_at: string | null;
          party_id: string;
          reservation_id: string | null;
          rest_amount: number;
          rest_date: string | null;
          rest_way: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          anchor: string;
          currency: string;
          debt_plan_id?: string | null;
          inst_at?: string | null;
          party_id: string;
          reservation_id?: string | null;
          rest_amount?: number;
          rest_date?: string | null;
          rest_way?: string | null;
          updated_at?: string;
        };
        Update: {
          anchor?: string;
          currency?: string;
          debt_plan_id?: string | null;
          inst_at?: string | null;
          party_id?: string;
          reservation_id?: string | null;
          rest_amount?: number;
          rest_date?: string | null;
          rest_way?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_cheque_plans_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_cheque_plans_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_cheques: {
        Row: {
          amount: number;
          bank_name: string;
          batch_id: string;
          bounce_count: number;
          bounce_fee: number;
          bounce_fee_count: number;
          bounce_reason: string | null;
          bounced_on: string | null;
          cheque_no: string;
          clear_key: string;
          cleared_on: string | null;
          created_at: string;
          created_by: string | null;
          crossed: boolean;
          currency: string;
          decided_at: string | null;
          decided_by: string | null;
          decision: string | null;
          decision_note: string | null;
          deposit_account_id: string | null;
          deposited_on: string | null;
          drawer_name: string;
          due_date: string;
          early_at: string | null;
          early_by: string | null;
          early_decided_at: string | null;
          early_decided_by: string | null;
          early_note: string | null;
          early_reason: string | null;
          early_status: string | null;
          endorsed_to: string | null;
          id: string;
          image_path: string | null;
          last_alert: string | null;
          party_id: string;
          receipt_document_id: string | null;
          ref: string;
          replaced_by: string | null;
          replaces: string | null;
          reservation_id: string | null;
          status: string;
          status_note: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          bank_name: string;
          batch_id: string;
          bounce_count?: number;
          bounce_fee?: number;
          bounce_fee_count?: number;
          bounce_reason?: string | null;
          bounced_on?: string | null;
          cheque_no: string;
          clear_key?: string;
          cleared_on?: string | null;
          created_at?: string;
          created_by?: string | null;
          crossed?: boolean;
          currency: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision?: string | null;
          decision_note?: string | null;
          deposit_account_id?: string | null;
          deposited_on?: string | null;
          drawer_name?: string;
          due_date: string;
          early_at?: string | null;
          early_by?: string | null;
          early_decided_at?: string | null;
          early_decided_by?: string | null;
          early_note?: string | null;
          early_reason?: string | null;
          early_status?: string | null;
          endorsed_to?: string | null;
          id?: string;
          image_path?: string | null;
          last_alert?: string | null;
          party_id: string;
          receipt_document_id?: string | null;
          ref: string;
          replaced_by?: string | null;
          replaces?: string | null;
          reservation_id?: string | null;
          status?: string;
          status_note?: string | null;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          bank_name?: string;
          batch_id?: string;
          bounce_count?: number;
          bounce_fee?: number;
          bounce_fee_count?: number;
          bounce_reason?: string | null;
          bounced_on?: string | null;
          cheque_no?: string;
          clear_key?: string;
          cleared_on?: string | null;
          created_at?: string;
          created_by?: string | null;
          crossed?: boolean;
          currency?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision?: string | null;
          decision_note?: string | null;
          deposit_account_id?: string | null;
          deposited_on?: string | null;
          drawer_name?: string;
          due_date?: string;
          early_at?: string | null;
          early_by?: string | null;
          early_decided_at?: string | null;
          early_decided_by?: string | null;
          early_note?: string | null;
          early_reason?: string | null;
          early_status?: string | null;
          endorsed_to?: string | null;
          id?: string;
          image_path?: string | null;
          last_alert?: string | null;
          party_id?: string;
          receipt_document_id?: string | null;
          ref?: string;
          replaced_by?: string | null;
          replaces?: string | null;
          reservation_id?: string | null;
          status?: string;
          status_note?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_cheques_batch_id_fkey";
            columns: ["batch_id"];
            isOneToOne: false;
            referencedRelation: "customer_cheque_batches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_cheques_deposit_account_id_fkey";
            columns: ["deposit_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_cheques_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_cheques_receipt_document_id_fkey";
            columns: ["receipt_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_cheques_replaced_by_fkey";
            columns: ["replaced_by"];
            isOneToOne: false;
            referencedRelation: "customer_cheques";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_cheques_replaces_fkey";
            columns: ["replaces"];
            isOneToOne: false;
            referencedRelation: "customer_cheques";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_cheques_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_debt_plan_items: {
        Row: {
          amount: number;
          due_date: string;
          plan_id: string;
          seq: number;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          due_date: string;
          plan_id: string;
          seq: number;
        };
        Update: {
          amount?: number;
          due_date?: string;
          plan_id?: string;
          seq?: number;
        };
        Relationships: [
          {
            foreignKeyName: "customer_debt_plan_items_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "customer_debt_plans";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_debt_plans: {
        Row: {
          created_at: string;
          created_by: string | null;
          currency: string;
          id: string;
          note: string;
          party_id: string;
          replaced_at: string | null;
          replaced_by: string | null;
          total: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          currency: string;
          id?: string;
          note?: string;
          party_id: string;
          replaced_at?: string | null;
          replaced_by?: string | null;
          total: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          note?: string;
          party_id?: string;
          replaced_at?: string | null;
          replaced_by?: string | null;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "customer_debt_plans_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_documents: {
        Row: {
          amount: number;
          booking_id: string | null;
          client_id: string;
          created_at: string;
          currency: string;
          description: string;
          details: NonNullable<Json>;
          due_date: string | null;
          id: string;
          issue_date: string;
          kind: Database["public"]["Enums"]["document_kind"];
          ledger_entry_id: number | null;
          number: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          booking_id?: string | null;
          client_id: string;
          created_at?: string;
          currency?: string;
          description?: string;
          details?: NonNullable<Json>;
          due_date?: string | null;
          id?: string;
          issue_date: string;
          kind: Database["public"]["Enums"]["document_kind"];
          ledger_entry_id?: number | null;
          number: string;
        };
        Update: {
          amount?: number;
          booking_id?: string | null;
          client_id?: string;
          created_at?: string;
          currency?: string;
          description?: string;
          details?: NonNullable<Json>;
          due_date?: string | null;
          id?: string;
          issue_date?: string;
          kind?: Database["public"]["Enums"]["document_kind"];
          ledger_entry_id?: number | null;
          number?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_documents_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_documents_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "client_balances";
            referencedColumns: ["client_id"];
          },
          {
            foreignKeyName: "customer_documents_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_documents_ledger_entry_id_fkey";
            columns: ["ledger_entry_id"];
            isOneToOne: true;
            referencedRelation: "client_ledger";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_installments: {
        Row: {
          amount: number;
          anchor_id: string;
          collection_baseline: Json | null;
          collection_targets: NonNullable<Json>;
          created_at: string;
          created_by: string | null;
          currency: string;
          due_date: string;
          id: string;
          note: string;
          replaced_at: string | null;
          replaced_by: string | null;
          reservation_ids: string[];
          seq: number;
          way: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          anchor_id: string;
          collection_baseline?: Json | null;
          collection_targets?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          due_date: string;
          id?: string;
          note?: string;
          replaced_at?: string | null;
          replaced_by?: string | null;
          reservation_ids: string[];
          seq: number;
          way: string;
        };
        Update: {
          amount?: number;
          anchor_id?: string;
          collection_baseline?: Json | null;
          collection_targets?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          due_date?: string;
          id?: string;
          note?: string;
          replaced_at?: string | null;
          replaced_by?: string | null;
          reservation_ids?: string[];
          seq?: number;
          way?: string;
        };
        Relationships: [];
      };
      customer_payment_purpose: {
        Row: {
          applied_amount: number | null;
          applied_at: string | null;
          created_at: string;
          created_by: string | null;
          document_id: string;
          purpose: string;
        };
        ComputedFields: never;
        Insert: {
          applied_amount?: number | null;
          applied_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          document_id: string;
          purpose: string;
        };
        Update: {
          applied_amount?: number | null;
          applied_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          document_id?: string;
          purpose?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_payment_purpose_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: true;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      destinations: {
        Row: {
          created_at: string;
          created_by: string | null;
          governorate_id: string | null;
          id: string;
          is_active: boolean;
          name: string;
          name_key: string | null;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          governorate_id?: string | null;
          id?: string;
          is_active?: boolean;
          name: string;
          name_key?: never;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          governorate_id?: string | null;
          id?: string;
          is_active?: boolean;
          name?: string;
          name_key?: never;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "destinations_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "destinations_governorate_id_fkey";
            columns: ["governorate_id"];
            isOneToOne: false;
            referencedRelation: "governorates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "destinations_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      email_outbox: {
        Row: {
          accommodation_id: string | null;
          attachment_bytes: number;
          attachment_names: string[];
          body: string;
          cc_emails: string[];
          created_at: string;
          doc_ref: string;
          error: string;
          group_id: string | null;
          id: string;
          kind: string;
          lang: string;
          message_id: string;
          party_id: string | null;
          reservation_id: string | null;
          sent_at: string | null;
          sent_by: string | null;
          side: string;
          status: string;
          subject: string;
          to_emails: string[];
          way: string;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id?: string | null;
          attachment_bytes?: number;
          attachment_names?: string[];
          body?: string;
          cc_emails?: string[];
          created_at?: string;
          doc_ref?: string;
          error?: string;
          group_id?: string | null;
          id?: string;
          kind: string;
          lang?: string;
          message_id?: string;
          party_id?: string | null;
          reservation_id?: string | null;
          sent_at?: string | null;
          sent_by?: string | null;
          side: string;
          status?: string;
          subject?: string;
          to_emails?: string[];
          way?: string;
        };
        Update: {
          accommodation_id?: string | null;
          attachment_bytes?: number;
          attachment_names?: string[];
          body?: string;
          cc_emails?: string[];
          created_at?: string;
          doc_ref?: string;
          error?: string;
          group_id?: string | null;
          id?: string;
          kind?: string;
          lang?: string;
          message_id?: string;
          party_id?: string | null;
          reservation_id?: string | null;
          sent_at?: string | null;
          sent_by?: string | null;
          side?: string;
          status?: string;
          subject?: string;
          to_emails?: string[];
          way?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_outbox_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_outbox_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_outbox_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      email_party_prefs: {
        Row: {
          note: string;
          off: boolean;
          party_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          note?: string;
          off?: boolean;
          party_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          note?: string;
          off?: boolean;
          party_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "email_party_prefs_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: true;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      email_settings: {
        Row: {
          bcc: string;
          id: number;
          reply_to: string;
          signature_ar: string;
          signature_en: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          bcc?: string;
          id?: number;
          reply_to?: string;
          signature_ar?: string;
          signature_en?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          bcc?: string;
          id?: number;
          reply_to?: string;
          signature_ar?: string;
          signature_en?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      expenses: {
        Row: {
          account_id: string;
          amount: number;
          approved_at: string | null;
          approved_by: string | null;
          bank_txn_id: string | null;
          created_at: string;
          currency: string;
          description: string;
          expense_date: string;
          id: string;
          idempotency_key: string;
          paid_by: string | null;
          paid_from: string | null;
          paid_on: string | null;
          receipt_path: string | null;
          ref: string;
          rejection_reason: string | null;
          status: Database["public"]["Enums"]["expense_status"];
          submitted_by: string | null;
          supplier_name: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          amount: number;
          approved_at?: string | null;
          approved_by?: string | null;
          bank_txn_id?: string | null;
          created_at?: string;
          currency?: string;
          description: string;
          expense_date: string;
          id?: string;
          idempotency_key: string;
          paid_by?: string | null;
          paid_from?: string | null;
          paid_on?: string | null;
          receipt_path?: string | null;
          ref: string;
          rejection_reason?: string | null;
          status?: Database["public"]["Enums"]["expense_status"];
          submitted_by?: string | null;
          supplier_name?: string;
        };
        Update: {
          account_id?: string;
          amount?: number;
          approved_at?: string | null;
          approved_by?: string | null;
          bank_txn_id?: string | null;
          created_at?: string;
          currency?: string;
          description?: string;
          expense_date?: string;
          id?: string;
          idempotency_key?: string;
          paid_by?: string | null;
          paid_from?: string | null;
          paid_on?: string | null;
          receipt_path?: string | null;
          ref?: string;
          rejection_reason?: string | null;
          status?: Database["public"]["Enums"]["expense_status"];
          submitted_by?: string | null;
          supplier_name?: string;
        };
        Relationships: [
          {
            foreignKeyName: "expenses_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "gl_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_approved_by_fkey";
            columns: ["approved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_bank_txn_id_fkey";
            columns: ["bank_txn_id"];
            isOneToOne: false;
            referencedRelation: "bank_transactions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_paid_by_fkey";
            columns: ["paid_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_paid_from_fkey";
            columns: ["paid_from"];
            isOneToOne: false;
            referencedRelation: "bank_account_balances";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_paid_from_fkey";
            columns: ["paid_from"];
            isOneToOne: false;
            referencedRelation: "bank_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      fin_allocations: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          document_id: string;
          id: string;
          note: string;
          release_reason: string;
          released_at: string | null;
          released_by: string | null;
          reservation_id: string;
          side: string;
          status: string;
          supplier_party_id: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          document_id: string;
          id?: string;
          note?: string;
          release_reason?: string;
          released_at?: string | null;
          released_by?: string | null;
          reservation_id: string;
          side: string;
          status?: string;
          supplier_party_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          document_id?: string;
          id?: string;
          note?: string;
          release_reason?: string;
          released_at?: string | null;
          released_by?: string | null;
          reservation_id?: string;
          side?: string;
          status?: string;
          supplier_party_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "fin_allocations_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_allocations_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "fin_allocations_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_allocations_released_by_fkey";
            columns: ["released_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_allocations_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_allocations_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_allocations_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      fin_cash_movements: {
        Row: {
          amount: number;
          cash_account_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          direction: number;
          document_id: string;
          id: string;
          movement_date: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          cash_account_id: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          direction: number;
          document_id: string;
          id?: string;
          movement_date: string;
        };
        Update: {
          amount?: number;
          cash_account_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          direction?: number;
          document_id?: string;
          id?: string;
          movement_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fin_cash_movements_cash_account_id_fkey";
            columns: ["cash_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_cash_movements_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_cash_movements_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "fin_cash_movements_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      fin_documents: {
        Row: {
          amount: number;
          cancelled_at: string | null;
          cancelled_by: string | null;
          cash_account_id: string | null;
          cost_center_id: string | null;
          counterparty_name: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          doc_date: string;
          expense_account_id: string | null;
          fx_rate: number | null;
          id: string;
          idempotency_key: string;
          kind: string;
          notes: string;
          party_id: string | null;
          payment_method_id: string | null;
          planned_allocations: NonNullable<Json>;
          posted_at: string | null;
          posted_by: string | null;
          reason: string;
          receipt_path: string;
          ref: string;
          reversal_of: string | null;
          status: string;
          supplier_party_id: string | null;
          to_cash_account_id: string | null;
          transfer_ref: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cash_account_id?: string | null;
          cost_center_id?: string | null;
          counterparty_name?: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          doc_date: string;
          expense_account_id?: string | null;
          fx_rate?: number | null;
          id?: string;
          idempotency_key: string;
          kind: string;
          notes?: string;
          party_id?: string | null;
          payment_method_id?: string | null;
          planned_allocations?: NonNullable<Json>;
          posted_at?: string | null;
          posted_by?: string | null;
          reason?: string;
          receipt_path?: string;
          ref: string;
          reversal_of?: string | null;
          status: string;
          supplier_party_id?: string | null;
          to_cash_account_id?: string | null;
          transfer_ref?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          amount?: number;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cash_account_id?: string | null;
          cost_center_id?: string | null;
          counterparty_name?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          doc_date?: string;
          expense_account_id?: string | null;
          fx_rate?: number | null;
          id?: string;
          idempotency_key?: string;
          kind?: string;
          notes?: string;
          party_id?: string | null;
          payment_method_id?: string | null;
          planned_allocations?: NonNullable<Json>;
          posted_at?: string | null;
          posted_by?: string | null;
          reason?: string;
          receipt_path?: string;
          ref?: string;
          reversal_of?: string | null;
          status?: string;
          supplier_party_id?: string | null;
          to_cash_account_id?: string | null;
          transfer_ref?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "fin_documents_cancelled_by_fkey";
            columns: ["cancelled_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_cash_account_id_fkey";
            columns: ["cash_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_cost_center_id_fkey";
            columns: ["cost_center_id"];
            isOneToOne: false;
            referencedRelation: "cost_centers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "fin_documents_expense_account_id_fkey";
            columns: ["expense_account_id"];
            isOneToOne: false;
            referencedRelation: "ledger_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_payment_method_id_fkey";
            columns: ["payment_method_id"];
            isOneToOne: false;
            referencedRelation: "payment_methods";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_posted_by_fkey";
            columns: ["posted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_reversal_of_fkey";
            columns: ["reversal_of"];
            isOneToOne: true;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_to_cash_account_id_fkey";
            columns: ["to_cash_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_documents_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      fin_transfer_checks: {
        Row: {
          created_at: string;
          created_by: string | null;
          document_id: string;
          kind: string;
          note: string;
          party_id: string | null;
          reservation_id: string | null;
          reversal_document_id: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          document_id: string;
          kind?: string;
          note?: string;
          party_id?: string | null;
          reservation_id?: string | null;
          reversal_document_id?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          document_id?: string;
          kind?: string;
          note?: string;
          party_id?: string | null;
          reservation_id?: string | null;
          reversal_document_id?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "fin_transfer_checks_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: true;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_transfer_checks_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_transfer_checks_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fin_transfer_checks_reversal_document_id_fkey";
            columns: ["reversal_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      fiscal_years: {
        Row: {
          closed_at: string;
          closed_by: string | null;
          entry_id: string | null;
          id: string;
          notes: string;
          profit: number;
          reopen_reason: string;
          reopened_at: string | null;
          reopened_by: string | null;
          reversal_entry_id: string | null;
          status: string;
          warnings: NonNullable<Json>;
          year: number;
          year_end: string;
        };
        ComputedFields: never;
        Insert: {
          closed_at?: string;
          closed_by?: string | null;
          entry_id?: string | null;
          id?: string;
          notes?: string;
          profit?: number;
          reopen_reason?: string;
          reopened_at?: string | null;
          reopened_by?: string | null;
          reversal_entry_id?: string | null;
          status?: string;
          warnings?: NonNullable<Json>;
          year: number;
          year_end: string;
        };
        Update: {
          closed_at?: string;
          closed_by?: string | null;
          entry_id?: string | null;
          id?: string;
          notes?: string;
          profit?: number;
          reopen_reason?: string;
          reopened_at?: string | null;
          reopened_by?: string | null;
          reversal_entry_id?: string | null;
          status?: string;
          warnings?: NonNullable<Json>;
          year?: number;
          year_end?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fiscal_years_entry_id_fkey";
            columns: ["entry_id"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fiscal_years_reversal_entry_id_fkey";
            columns: ["reversal_entry_id"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
        ];
      };
      fixed_asset_classes: {
        Row: {
          account_id: string;
          life_months: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          life_months: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          account_id?: string;
          life_months?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "fixed_asset_classes_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: true;
            referencedRelation: "ledger_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      fixed_asset_depreciation: {
        Row: {
          amount: number;
          asset_id: string;
          created_at: string;
          entry_id: string | null;
          id: string;
          kind: string;
          month: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          asset_id: string;
          created_at?: string;
          entry_id?: string | null;
          id?: string;
          kind?: string;
          month: string;
        };
        Update: {
          amount?: number;
          asset_id?: string;
          created_at?: string;
          entry_id?: string | null;
          id?: string;
          kind?: string;
          month?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fixed_asset_depreciation_asset_id_fkey";
            columns: ["asset_id"];
            isOneToOne: false;
            referencedRelation: "fixed_assets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fixed_asset_depreciation_entry_id_fkey";
            columns: ["entry_id"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
        ];
      };
      fixed_assets: {
        Row: {
          account_id: string;
          code: string;
          cost: number;
          created_at: string;
          created_by: string | null;
          custodian_id: string | null;
          disposal_entry_id: string | null;
          disposal_reason: string;
          disposed_on: string | null;
          document_id: string | null;
          id: string;
          in_service: string;
          life_months: number;
          location: string;
          name: string;
          notes: string;
          opening_accum: number;
          opening_as_of: string | null;
          opening_entry_id: string | null;
          sale_document_id: string | null;
          sale_price: number | null;
          salvage: number;
          serial: string;
          source: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          code?: string;
          cost: number;
          created_at?: string;
          created_by?: string | null;
          custodian_id?: string | null;
          disposal_entry_id?: string | null;
          disposal_reason?: string;
          disposed_on?: string | null;
          document_id?: string | null;
          id?: string;
          in_service: string;
          life_months: number;
          location?: string;
          name: string;
          notes?: string;
          opening_accum?: number;
          opening_as_of?: string | null;
          opening_entry_id?: string | null;
          sale_document_id?: string | null;
          sale_price?: number | null;
          salvage?: number;
          serial?: string;
          source: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          account_id?: string;
          code?: string;
          cost?: number;
          created_at?: string;
          created_by?: string | null;
          custodian_id?: string | null;
          disposal_entry_id?: string | null;
          disposal_reason?: string;
          disposed_on?: string | null;
          document_id?: string | null;
          id?: string;
          in_service?: string;
          life_months?: number;
          location?: string;
          name?: string;
          notes?: string;
          opening_accum?: number;
          opening_as_of?: string | null;
          opening_entry_id?: string | null;
          sale_document_id?: string | null;
          sale_price?: number | null;
          salvage?: number;
          serial?: string;
          source?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fixed_assets_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "ledger_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fixed_assets_custodian_id_fkey";
            columns: ["custodian_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fixed_assets_disposal_entry_id_fkey";
            columns: ["disposal_entry_id"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fixed_assets_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: true;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fixed_assets_opening_entry_id_fkey";
            columns: ["opening_entry_id"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fixed_assets_sale_document_id_fkey";
            columns: ["sale_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      fx_rates: {
        Row: {
          currency: string;
          rate: number;
          rate_date: string;
          source: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          currency: string;
          rate: number;
          rate_date: string;
          source: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          currency?: string;
          rate?: number;
          rate_date?: string;
          source?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "fx_rates_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
        ];
      };
      fx_settings: {
        Row: {
          id: boolean;
          last_fetch_at: string | null;
          last_fetch_ok: boolean | null;
          last_message: string;
          provider_time: string;
        };
        ComputedFields: never;
        Insert: {
          id?: boolean;
          last_fetch_at?: string | null;
          last_fetch_ok?: boolean | null;
          last_message?: string;
          provider_time?: string;
        };
        Update: {
          id?: boolean;
          last_fetch_at?: string | null;
          last_fetch_ok?: boolean | null;
          last_message?: string;
          provider_time?: string;
        };
        Relationships: [];
      };
      gl_accounts: {
        Row: {
          account_type: Database["public"]["Enums"]["account_type"];
          code: string;
          created_at: string;
          id: string;
          is_active: boolean;
          is_expense_category: boolean;
          name: string;
          system_key: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_type: Database["public"]["Enums"]["account_type"];
          code: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_expense_category?: boolean;
          name: string;
          system_key?: string | null;
        };
        Update: {
          account_type?: Database["public"]["Enums"]["account_type"];
          code?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_expense_category?: boolean;
          name?: string;
          system_key?: string | null;
        };
        Relationships: [];
      };
      governorates: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          name: string;
          name_key: string | null;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          name: string;
          name_key?: never;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          name?: string;
          name_key?: never;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "governorates_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "governorates_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_bookings: {
        Row: {
          checked_in_at: string | null;
          checked_in_by: string | null;
          checked_out_at: string | null;
          checked_out_by: string | null;
          created_at: string;
          created_by: string | null;
          credit_approved_at: string | null;
          credit_approved_by: string | null;
          credit_note: string;
          extra_id: string | null;
          hotel_confirmed_at: string | null;
          hotel_confirmed_by: string | null;
          kind: string;
          no_show_at: string | null;
          no_show_by: string | null;
          no_show_note: string;
          occ_guests: number | null;
          occ_rooms: number | null;
          refund_document_id: string | null;
          refunded_at: string | null;
          reservation_id: string;
          return_in_at: string | null;
          return_in_by: string | null;
          return_in_note: string;
          sent_to_hotel_at: string | null;
          sent_to_hotel_by: string | null;
          stage: string;
          stay_id: string | null;
          supplier_due_date: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          checked_in_at?: string | null;
          checked_in_by?: string | null;
          checked_out_at?: string | null;
          checked_out_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          credit_approved_at?: string | null;
          credit_approved_by?: string | null;
          credit_note?: string;
          extra_id?: string | null;
          hotel_confirmed_at?: string | null;
          hotel_confirmed_by?: string | null;
          kind?: string;
          no_show_at?: string | null;
          no_show_by?: string | null;
          no_show_note?: string;
          occ_guests?: number | null;
          occ_rooms?: number | null;
          refund_document_id?: string | null;
          refunded_at?: string | null;
          reservation_id: string;
          return_in_at?: string | null;
          return_in_by?: string | null;
          return_in_note?: string;
          sent_to_hotel_at?: string | null;
          sent_to_hotel_by?: string | null;
          stage?: string;
          stay_id?: string | null;
          supplier_due_date?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          checked_in_at?: string | null;
          checked_in_by?: string | null;
          checked_out_at?: string | null;
          checked_out_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          credit_approved_at?: string | null;
          credit_approved_by?: string | null;
          credit_note?: string;
          extra_id?: string | null;
          hotel_confirmed_at?: string | null;
          hotel_confirmed_by?: string | null;
          kind?: string;
          no_show_at?: string | null;
          no_show_by?: string | null;
          no_show_note?: string;
          occ_guests?: number | null;
          occ_rooms?: number | null;
          refund_document_id?: string | null;
          refunded_at?: string | null;
          reservation_id?: string;
          return_in_at?: string | null;
          return_in_by?: string | null;
          return_in_note?: string;
          sent_to_hotel_at?: string | null;
          sent_to_hotel_by?: string | null;
          stage?: string;
          stay_id?: string | null;
          supplier_due_date?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "hotel_bookings_extra_id_fkey";
            columns: ["extra_id"];
            isOneToOne: true;
            referencedRelation: "reservation_extras";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_bookings_no_show_by_fkey";
            columns: ["no_show_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_bookings_refund_document_id_fkey";
            columns: ["refund_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_bookings_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: true;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_bookings_stay_id_fkey";
            columns: ["stay_id"];
            isOneToOne: true;
            referencedRelation: "reservation_stays";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_ledger: {
        Row: {
          amount: number;
          bank_txn_id: string | null;
          booking_id: string | null;
          created_at: string;
          created_by: string | null;
          description: string;
          due_date: string | null;
          entry_date: string;
          entry_type: Database["public"]["Enums"]["hotel_entry_type"];
          hotel_id: string;
          id: number;
          idempotency_key: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          bank_txn_id?: string | null;
          booking_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          due_date?: string | null;
          entry_date?: string;
          entry_type: Database["public"]["Enums"]["hotel_entry_type"];
          hotel_id: string;
          id?: never;
          idempotency_key: string;
        };
        Update: {
          amount?: number;
          bank_txn_id?: string | null;
          booking_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          due_date?: string | null;
          entry_date?: string;
          entry_type?: Database["public"]["Enums"]["hotel_entry_type"];
          hotel_id?: string;
          id?: never;
          idempotency_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hotel_ledger_bank_txn_id_fkey";
            columns: ["bank_txn_id"];
            isOneToOne: false;
            referencedRelation: "bank_transactions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_ledger_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_ledger_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_ledger_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotel_balances";
            referencedColumns: ["hotel_id"];
          },
          {
            foreignKeyName: "hotel_ledger_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_rates: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          cancellation_terms: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          extra_charges: number;
          hotel_id: string;
          id: string;
          meal_plan: string;
          min_sell_price: number;
          notes: string;
          occupancy: number;
          pricing_unit: Database["public"]["Enums"]["pricing_unit"];
          priority: number;
          room_type: string;
          source_request_id: string | null;
          status: Database["public"]["Enums"]["rate_status"];
          supplier_cost: number;
          supplier_quote_ref: string | null;
          taxes_note: string;
          updated_at: string;
          updated_by: string | null;
          valid_from: string;
          valid_to: string;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          cancellation_terms?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          extra_charges?: number;
          hotel_id: string;
          id?: string;
          meal_plan?: string;
          min_sell_price: number;
          notes?: string;
          occupancy?: number;
          pricing_unit?: Database["public"]["Enums"]["pricing_unit"];
          priority?: number;
          room_type: string;
          source_request_id?: string | null;
          status?: Database["public"]["Enums"]["rate_status"];
          supplier_cost: number;
          supplier_quote_ref?: string | null;
          taxes_note?: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_from: string;
          valid_to: string;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          cancellation_terms?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          extra_charges?: number;
          hotel_id?: string;
          id?: string;
          meal_plan?: string;
          min_sell_price?: number;
          notes?: string;
          occupancy?: number;
          pricing_unit?: Database["public"]["Enums"]["pricing_unit"];
          priority?: number;
          room_type?: string;
          source_request_id?: string | null;
          status?: Database["public"]["Enums"]["rate_status"];
          supplier_cost?: number;
          supplier_quote_ref?: string | null;
          taxes_note?: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_from?: string;
          valid_to?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hotel_rates_approved_by_fkey";
            columns: ["approved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_rates_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_rates_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotel_balances";
            referencedColumns: ["hotel_id"];
          },
          {
            foreignKeyName: "hotel_rates_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_rates_source_request_id_fkey";
            columns: ["source_request_id"];
            isOneToOne: false;
            referencedRelation: "price_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_rates_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_room_arrivals: {
        Row: {
          marked_at: string;
          marked_by: string | null;
          note: string;
          postpone_to: string | null;
          reservation_id: string;
          room_type_id: string;
          status: string;
          unit_idx: number;
        };
        ComputedFields: never;
        Insert: {
          marked_at?: string;
          marked_by?: string | null;
          note?: string;
          postpone_to?: string | null;
          reservation_id: string;
          room_type_id: string;
          status: string;
          unit_idx: number;
        };
        Update: {
          marked_at?: string;
          marked_by?: string | null;
          note?: string;
          postpone_to?: string | null;
          reservation_id?: string;
          room_type_id?: string;
          status?: string;
          unit_idx?: number;
        };
        Relationships: [
          {
            foreignKeyName: "hotel_room_arrivals_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_room_info: {
        Row: {
          reservation_id: string;
          room_no: string;
          room_type_id: string;
          unit_idx: number;
        };
        ComputedFields: never;
        Insert: {
          reservation_id: string;
          room_no?: string;
          room_type_id: string;
          unit_idx: number;
        };
        Update: {
          reservation_id?: string;
          room_no?: string;
          room_type_id?: string;
          unit_idx?: number;
        };
        Relationships: [
          {
            foreignKeyName: "hotel_room_info_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      hotels: {
        Row: {
          account_manager_id: string | null;
          address: string;
          category: string;
          code: string;
          contact_name: string;
          contract_end: string | null;
          contract_ref: string | null;
          contract_start: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          destination: string;
          email: string;
          id: string;
          is_contracted: boolean;
          name: string;
          notes: string;
          payment_terms_days: number;
          phone: string;
          status: Database["public"]["Enums"]["record_status"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account_manager_id?: string | null;
          address?: string;
          category?: string;
          code: string;
          contact_name?: string;
          contract_end?: string | null;
          contract_ref?: string | null;
          contract_start?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          destination: string;
          email?: string;
          id?: string;
          is_contracted?: boolean;
          name: string;
          notes?: string;
          payment_terms_days?: number;
          phone?: string;
          status?: Database["public"]["Enums"]["record_status"];
          updated_at?: string;
        };
        Update: {
          account_manager_id?: string | null;
          address?: string;
          category?: string;
          code?: string;
          contact_name?: string;
          contract_end?: string | null;
          contract_ref?: string | null;
          contract_start?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          destination?: string;
          email?: string;
          id?: string;
          is_contracted?: boolean;
          name?: string;
          notes?: string;
          payment_terms_days?: number;
          phone?: string;
          status?: Database["public"]["Enums"]["record_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hotels_account_manager_id_fkey";
            columns: ["account_manager_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotels_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      hr_attendance: {
        Row: {
          check_in_at: string | null;
          check_out_at: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string;
          early_min: number;
          id: string;
          in_accuracy: number | null;
          in_distance: number | null;
          in_lat: number | null;
          in_lng: number | null;
          in_location_id: string | null;
          in_reason: string;
          in_state: string | null;
          late_min: number;
          out_accuracy: number | null;
          out_distance: number | null;
          out_lat: number | null;
          out_lng: number | null;
          out_location_id: string | null;
          out_reason: string;
          out_state: string | null;
          user_id: string;
          work_date: string;
        };
        ComputedFields: never;
        Insert: {
          check_in_at?: string | null;
          check_out_at?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          early_min?: number;
          id?: string;
          in_accuracy?: number | null;
          in_distance?: number | null;
          in_lat?: number | null;
          in_lng?: number | null;
          in_location_id?: string | null;
          in_reason?: string;
          in_state?: string | null;
          late_min?: number;
          out_accuracy?: number | null;
          out_distance?: number | null;
          out_lat?: number | null;
          out_lng?: number | null;
          out_location_id?: string | null;
          out_reason?: string;
          out_state?: string | null;
          user_id: string;
          work_date: string;
        };
        Update: {
          check_in_at?: string | null;
          check_out_at?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          early_min?: number;
          id?: string;
          in_accuracy?: number | null;
          in_distance?: number | null;
          in_lat?: number | null;
          in_lng?: number | null;
          in_location_id?: string | null;
          in_reason?: string;
          in_state?: string | null;
          late_min?: number;
          out_accuracy?: number | null;
          out_distance?: number | null;
          out_lat?: number | null;
          out_lng?: number | null;
          out_location_id?: string | null;
          out_reason?: string;
          out_state?: string | null;
          user_id?: string;
          work_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hr_attendance_in_location_id_fkey";
            columns: ["in_location_id"];
            isOneToOne: false;
            referencedRelation: "hr_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hr_attendance_out_location_id_fkey";
            columns: ["out_location_id"];
            isOneToOne: false;
            referencedRelation: "hr_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hr_attendance_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      hr_day_mark_log: {
        Row: {
          changed_at: string;
          changed_by: string | null;
          id: string;
          new_status: string;
          note: string;
          old_status: string | null;
          user_id: string;
          work_date: string;
        };
        ComputedFields: never;
        Insert: {
          changed_at?: string;
          changed_by?: string | null;
          id?: string;
          new_status: string;
          note?: string;
          old_status?: string | null;
          user_id: string;
          work_date: string;
        };
        Update: {
          changed_at?: string;
          changed_by?: string | null;
          id?: string;
          new_status?: string;
          note?: string;
          old_status?: string | null;
          user_id?: string;
          work_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hr_day_mark_log_changed_by_fkey";
            columns: ["changed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hr_day_mark_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      hr_day_marks: {
        Row: {
          marked_at: string;
          marked_by: string | null;
          note: string;
          status: string;
          user_id: string;
          work_date: string;
        };
        ComputedFields: never;
        Insert: {
          marked_at?: string;
          marked_by?: string | null;
          note?: string;
          status: string;
          user_id: string;
          work_date: string;
        };
        Update: {
          marked_at?: string;
          marked_by?: string | null;
          note?: string;
          status?: string;
          user_id?: string;
          work_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hr_day_marks_marked_by_fkey";
            columns: ["marked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hr_day_marks_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      hr_employees: {
        Row: {
          attendance_by: string | null;
          contract_type: string;
          department: string;
          emergency_name: string;
          emergency_phone: string;
          employee_no: string;
          end_date: string | null;
          hire_date: string | null;
          manager_id: string | null;
          no_login: boolean;
          notes: string;
          phone: string;
          probation_end: string | null;
          status: string;
          updated_at: string;
          updated_by: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          attendance_by?: string | null;
          contract_type?: string;
          department?: string;
          emergency_name?: string;
          emergency_phone?: string;
          employee_no?: string;
          end_date?: string | null;
          hire_date?: string | null;
          manager_id?: string | null;
          no_login?: boolean;
          notes?: string;
          phone?: string;
          probation_end?: string | null;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id: string;
        };
        Update: {
          attendance_by?: string | null;
          contract_type?: string;
          department?: string;
          emergency_name?: string;
          emergency_phone?: string;
          employee_no?: string;
          end_date?: string | null;
          hire_date?: string | null;
          manager_id?: string | null;
          no_login?: boolean;
          notes?: string;
          phone?: string;
          probation_end?: string | null;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hr_employees_attendance_by_fkey";
            columns: ["attendance_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hr_employees_manager_id_fkey";
            columns: ["manager_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hr_employees_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      hr_holidays: {
        Row: {
          day: string;
          name: string;
        };
        ComputedFields: never;
        Insert: {
          day: string;
          name: string;
        };
        Update: {
          day?: string;
          name?: string;
        };
        Relationships: [];
      };
      hr_leave_requests: {
        Row: {
          created_at: string;
          days: number;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string;
          from_date: string;
          id: string;
          kind: string;
          reason: string;
          requested_by: string | null;
          status: string;
          to_date: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          days: number;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          from_date: string;
          id?: string;
          kind: string;
          reason?: string;
          requested_by?: string | null;
          status?: string;
          to_date: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          days?: number;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          from_date?: string;
          id?: string;
          kind?: string;
          reason?: string;
          requested_by?: string | null;
          status?: string;
          to_date?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hr_leave_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hr_leave_requests_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      hr_locations: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          lat: number;
          lng: number;
          name: string;
          radius_m: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          lat: number;
          lng: number;
          name: string;
          radius_m?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          lat?: number;
          lng?: number;
          name?: string;
          radius_m?: number;
        };
        Relationships: [];
      };
      hr_review_cycles: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          period_from: string;
          period_to: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name: string;
          period_from: string;
          period_to: string;
          status?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name?: string;
          period_from?: string;
          period_to?: string;
          status?: string;
        };
        Relationships: [];
      };
      hr_reviews: {
        Row: {
          attendance_rate: number | null;
          comment: string;
          created_at: string;
          cycle_id: string;
          id: string;
          improve: string;
          kpi_score: number | null;
          overall: number | null;
          reviewer_id: string;
          scores: NonNullable<Json>;
          status: string;
          strengths: string;
          submitted_at: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          attendance_rate?: number | null;
          comment?: string;
          created_at?: string;
          cycle_id: string;
          id?: string;
          improve?: string;
          kpi_score?: number | null;
          overall?: number | null;
          reviewer_id: string;
          scores?: NonNullable<Json>;
          status?: string;
          strengths?: string;
          submitted_at?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          attendance_rate?: number | null;
          comment?: string;
          created_at?: string;
          cycle_id?: string;
          id?: string;
          improve?: string;
          kpi_score?: number | null;
          overall?: number | null;
          reviewer_id?: string;
          scores?: NonNullable<Json>;
          status?: string;
          strengths?: string;
          submitted_at?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hr_reviews_cycle_id_fkey";
            columns: ["cycle_id"];
            isOneToOne: false;
            referencedRelation: "hr_review_cycles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hr_reviews_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      hr_settings: {
        Row: {
          absence_days: number;
          grace_min: number;
          id: boolean;
          late_mode: string;
          max_accuracy_m: number;
          payroll_days: number;
          updated_at: string;
          updated_by: string | null;
          weekend_days: number[];
          work_end: string;
          work_start: string;
        };
        ComputedFields: never;
        Insert: {
          absence_days?: number;
          grace_min?: number;
          id?: boolean;
          late_mode?: string;
          max_accuracy_m?: number;
          payroll_days?: number;
          updated_at?: string;
          updated_by?: string | null;
          weekend_days?: number[];
          work_end?: string;
          work_start?: string;
        };
        Update: {
          absence_days?: number;
          grace_min?: number;
          id?: boolean;
          late_mode?: string;
          max_accuracy_m?: number;
          payroll_days?: number;
          updated_at?: string;
          updated_by?: string | null;
          weekend_days?: number[];
          work_end?: string;
          work_start?: string;
        };
        Relationships: [];
      };
      hr_task_templates: {
        Row: {
          auto_key: string | null;
          id: string;
          is_active: boolean;
          kind: string;
          sort_no: number;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          auto_key?: string | null;
          id?: string;
          is_active?: boolean;
          kind: string;
          sort_no?: number;
          title: string;
        };
        Update: {
          auto_key?: string | null;
          id?: string;
          is_active?: boolean;
          kind?: string;
          sort_no?: number;
          title?: string;
        };
        Relationships: [];
      };
      hr_tasks: {
        Row: {
          auto_key: string | null;
          created_at: string;
          done_at: string | null;
          done_by: string | null;
          id: string;
          is_done: boolean;
          kind: string;
          note: string;
          sort_no: number;
          title: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          auto_key?: string | null;
          created_at?: string;
          done_at?: string | null;
          done_by?: string | null;
          id?: string;
          is_done?: boolean;
          kind: string;
          note?: string;
          sort_no?: number;
          title: string;
          user_id: string;
        };
        Update: {
          auto_key?: string | null;
          created_at?: string;
          done_at?: string | null;
          done_by?: string | null;
          id?: string;
          is_done?: boolean;
          kind?: string;
          note?: string;
          sort_no?: number;
          title?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hr_tasks_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      inbox_items: {
        Row: {
          body: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_read: boolean;
          kind: string;
          link: string | null;
          reservation_id: string | null;
          starred: boolean;
          title: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          body?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_read?: boolean;
          kind: string;
          link?: string | null;
          reservation_id?: string | null;
          starred?: boolean;
          title: string;
          user_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_read?: boolean;
          kind?: string;
          link?: string | null;
          reservation_id?: string | null;
          starred?: boolean;
          title?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inbox_items_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inbox_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      journal_entries: {
        Row: {
          booking_id: string | null;
          created_at: string;
          created_by: string | null;
          description: string;
          entry_date: string;
          id: string;
          idempotency_key: string;
          posted_at: string | null;
          posted_by: string | null;
          ref: string;
          reversal_of: string | null;
          reversed_by: string | null;
          source: string;
          source_id: string | null;
          status: Database["public"]["Enums"]["journal_status"];
        };
        ComputedFields: never;
        Insert: {
          booking_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          entry_date: string;
          id?: string;
          idempotency_key: string;
          posted_at?: string | null;
          posted_by?: string | null;
          ref: string;
          reversal_of?: string | null;
          reversed_by?: string | null;
          source?: string;
          source_id?: string | null;
          status?: Database["public"]["Enums"]["journal_status"];
        };
        Update: {
          booking_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          entry_date?: string;
          id?: string;
          idempotency_key?: string;
          posted_at?: string | null;
          posted_by?: string | null;
          ref?: string;
          reversal_of?: string | null;
          reversed_by?: string | null;
          source?: string;
          source_id?: string | null;
          status?: Database["public"]["Enums"]["journal_status"];
        };
        Relationships: [
          {
            foreignKeyName: "journal_entries_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "journal_entries_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "journal_entries_posted_by_fkey";
            columns: ["posted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "journal_entries_reversal_of_fkey";
            columns: ["reversal_of"];
            isOneToOne: false;
            referencedRelation: "journal_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "journal_entries_reversed_by_fkey";
            columns: ["reversed_by"];
            isOneToOne: false;
            referencedRelation: "journal_entries";
            referencedColumns: ["id"];
          },
        ];
      };
      journal_lines: {
        Row: {
          account_id: string;
          client_id: string | null;
          credit: number;
          debit: number;
          entry_id: string;
          hotel_id: string | null;
          id: number;
          memo: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          client_id?: string | null;
          credit?: number;
          debit?: number;
          entry_id: string;
          hotel_id?: string | null;
          id?: never;
          memo?: string;
        };
        Update: {
          account_id?: string;
          client_id?: string | null;
          credit?: number;
          debit?: number;
          entry_id?: string;
          hotel_id?: string | null;
          id?: never;
          memo?: string;
        };
        Relationships: [
          {
            foreignKeyName: "journal_lines_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "gl_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "journal_lines_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "client_balances";
            referencedColumns: ["client_id"];
          },
          {
            foreignKeyName: "journal_lines_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "journal_lines_entry_id_fkey";
            columns: ["entry_id"];
            isOneToOne: false;
            referencedRelation: "journal_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "journal_lines_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotel_balances";
            referencedColumns: ["hotel_id"];
          },
          {
            foreignKeyName: "journal_lines_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
        ];
      };
      kpi_targets: {
        Row: {
          created_at: string;
          created_by: string | null;
          metric: string;
          month: string;
          target: number | null;
          updated_at: string;
          updated_by: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          metric: string;
          month: string;
          target?: number | null;
          updated_at?: string;
          updated_by?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          metric?: string;
          month?: string;
          target?: number | null;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "kpi_targets_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      ledger_accounts: {
        Row: {
          cash_account_id: string | null;
          code: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          is_group: boolean;
          name: string;
          notes: string;
          parent_id: string | null;
          system_key: string | null;
          type: string;
        };
        ComputedFields: never;
        Insert: {
          cash_account_id?: string | null;
          code: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          is_group?: boolean;
          name: string;
          notes?: string;
          parent_id?: string | null;
          system_key?: string | null;
          type: string;
        };
        Update: {
          cash_account_id?: string | null;
          code?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          is_group?: boolean;
          name?: string;
          notes?: string;
          parent_id?: string | null;
          system_key?: string | null;
          type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ledger_accounts_cash_account_id_fkey";
            columns: ["cash_account_id"];
            isOneToOne: true;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_accounts_parent_id_fkey";
            columns: ["parent_id"];
            isOneToOne: false;
            referencedRelation: "ledger_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      ledger_entries: {
        Row: {
          created_at: string;
          created_by: string | null;
          document_id: string | null;
          entry_date: string;
          id: string;
          idempotency_key: string | null;
          line_id: string | null;
          memo: string;
          ref: string;
          reservation_id: string | null;
          reversal_of: string | null;
          reversed_by: string | null;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          document_id?: string | null;
          entry_date: string;
          id?: string;
          idempotency_key?: string | null;
          line_id?: string | null;
          memo?: string;
          ref: string;
          reservation_id?: string | null;
          reversal_of?: string | null;
          reversed_by?: string | null;
          source: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          document_id?: string | null;
          entry_date?: string;
          id?: string;
          idempotency_key?: string | null;
          line_id?: string | null;
          memo?: string;
          ref?: string;
          reservation_id?: string | null;
          reversal_of?: string | null;
          reversed_by?: string | null;
          source?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ledger_entries_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_entries_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_entries_reversal_of_fkey";
            columns: ["reversal_of"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_entries_reversed_by_fkey";
            columns: ["reversed_by"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
        ];
      };
      ledger_lines: {
        Row: {
          account_id: string;
          base_credit: number | null;
          base_debit: number | null;
          cost_center_id: string | null;
          credit: number;
          currency: string;
          debit: number;
          entry_id: string;
          fx_currency: string | null;
          fx_rate: number | null;
          id: number;
          line_id: string | null;
          memo: string;
          party_id: string | null;
          reservation_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          base_credit?: number | null;
          base_debit?: number | null;
          cost_center_id?: string | null;
          credit?: number;
          currency: string;
          debit?: number;
          entry_id: string;
          fx_currency?: string | null;
          fx_rate?: number | null;
          id?: number;
          line_id?: string | null;
          memo?: string;
          party_id?: string | null;
          reservation_id?: string | null;
        };
        Update: {
          account_id?: string;
          base_credit?: number | null;
          base_debit?: number | null;
          cost_center_id?: string | null;
          credit?: number;
          currency?: string;
          debit?: number;
          entry_id?: string;
          fx_currency?: string | null;
          fx_rate?: number | null;
          id?: number;
          line_id?: string | null;
          memo?: string;
          party_id?: string | null;
          reservation_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ledger_lines_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "ledger_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_lines_cost_center_id_fkey";
            columns: ["cost_center_id"];
            isOneToOne: false;
            referencedRelation: "cost_centers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_lines_entry_id_fkey";
            columns: ["entry_id"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_lines_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_lines_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      ledger_settings: {
        Row: {
          id: boolean;
          lock_date: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          id?: boolean;
          lock_date?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          id?: boolean;
          lock_date?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      min_margins: {
        Row: {
          amount: number;
          kind: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount?: number;
          kind: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          amount?: number;
          kind?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          body: string;
          created_at: string;
          dedupe_key: string | null;
          id: string;
          kind: string;
          link: string | null;
          read_at: string | null;
          title: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          body?: string;
          created_at?: string;
          dedupe_key?: string | null;
          id?: string;
          kind: string;
          link?: string | null;
          read_at?: string | null;
          title: string;
          user_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          dedupe_key?: string | null;
          id?: string;
          kind?: string;
          link?: string | null;
          read_at?: string | null;
          title?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      parties: {
        Row: {
          address: string;
          archive_reason: string;
          archived_at: string | null;
          archived_by: string | null;
          category_id: string;
          code: string;
          commercial_registration: string;
          company_type: string | null;
          confirm_hours: number | null;
          confirm_via: string;
          created_at: string;
          created_by: string | null;
          credit_limit: number | null;
          deal_mode: string | null;
          default_currency: string;
          id: string;
          is_customer: boolean;
          is_demo: boolean;
          is_individual: boolean;
          is_supplier: boolean;
          legal_name: string;
          name: string;
          name_key: string | null;
          notes: string;
          org_kind: string | null;
          payment_due_days: number;
          payment_mode: string;
          payment_terms_days: number;
          status: string;
          supplier_types: string[];
          tax_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string;
          archive_reason?: string;
          archived_at?: string | null;
          archived_by?: string | null;
          category_id: string;
          code: string;
          commercial_registration?: string;
          company_type?: string | null;
          confirm_hours?: number | null;
          confirm_via?: string;
          created_at?: string;
          created_by?: string | null;
          credit_limit?: number | null;
          deal_mode?: string | null;
          default_currency?: string;
          id?: string;
          is_customer?: boolean;
          is_demo?: boolean;
          is_individual?: boolean;
          is_supplier?: boolean;
          legal_name?: string;
          name: string;
          name_key?: never;
          notes?: string;
          org_kind?: string | null;
          payment_due_days?: number;
          payment_mode?: string;
          payment_terms_days?: number;
          status?: string;
          supplier_types?: string[];
          tax_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          address?: string;
          archive_reason?: string;
          archived_at?: string | null;
          archived_by?: string | null;
          category_id?: string;
          code?: string;
          commercial_registration?: string;
          company_type?: string | null;
          confirm_hours?: number | null;
          confirm_via?: string;
          created_at?: string;
          created_by?: string | null;
          credit_limit?: number | null;
          deal_mode?: string | null;
          default_currency?: string;
          id?: string;
          is_customer?: boolean;
          is_demo?: boolean;
          is_individual?: boolean;
          is_supplier?: boolean;
          legal_name?: string;
          name?: string;
          name_key?: never;
          notes?: string;
          org_kind?: string | null;
          payment_due_days?: number;
          payment_mode?: string;
          payment_terms_days?: number;
          status?: string;
          supplier_types?: string[];
          tax_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "parties_archived_by_fkey";
            columns: ["archived_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "parties_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "party_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "parties_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "parties_default_currency_fkey";
            columns: ["default_currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "parties_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      party_adjustments: {
        Row: {
          amount: number;
          cancel_entry_id: string | null;
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          entry_date: string;
          entry_id: string | null;
          id: string;
          idempotency_key: string;
          kind: string;
          party_id: string;
          reason: string;
          side: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          cancel_entry_id?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          entry_date: string;
          entry_id?: string | null;
          id?: string;
          idempotency_key: string;
          kind?: string;
          party_id: string;
          reason: string;
          side: string;
        };
        Update: {
          amount?: number;
          cancel_entry_id?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          entry_date?: string;
          entry_id?: string | null;
          id?: string;
          idempotency_key?: string;
          kind?: string;
          party_id?: string;
          reason?: string;
          side?: string;
        };
        Relationships: [
          {
            foreignKeyName: "party_adjustments_cancel_entry_id_fkey";
            columns: ["cancel_entry_id"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_adjustments_entry_id_fkey";
            columns: ["entry_id"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_adjustments_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      party_categories: {
        Row: {
          code_prefix: string;
          created_at: string;
          created_by: string | null;
          description: string;
          id: string;
          is_active: boolean;
          name: string;
          name_key: string | null;
          next_number: number;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          code_prefix: string;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          name_key?: never;
          next_number?: number;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          code_prefix?: string;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          name_key?: never;
          next_number?: number;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "party_categories_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_categories_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      party_contacts: {
        Row: {
          created_at: string;
          created_by: string | null;
          department: string;
          email: string;
          id: string;
          is_active: boolean;
          is_primary: boolean;
          name: string;
          notes: string;
          party_id: string;
          phone: string;
          role: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          department?: string;
          email?: string;
          id?: string;
          is_active?: boolean;
          is_primary?: boolean;
          name?: string;
          notes?: string;
          party_id: string;
          phone?: string;
          role?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          department?: string;
          email?: string;
          id?: string;
          is_active?: boolean;
          is_primary?: boolean;
          name?: string;
          notes?: string;
          party_id?: string;
          phone?: string;
          role?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "party_contacts_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_contacts_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_contacts_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      party_cust_wht: {
        Row: {
          applies: boolean;
          party_id: string;
          rate: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          applies?: boolean;
          party_id: string;
          rate?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          applies?: boolean;
          party_id?: string;
          rate?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "party_cust_wht_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: true;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      party_discounts: {
        Row: {
          amount: number;
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          document_id: string;
          id: string;
          idempotency_key: string;
          items: NonNullable<Json>;
          pair_document_id: string;
          party_id: string;
          reason: string;
          side: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          document_id: string;
          id?: string;
          idempotency_key: string;
          items?: NonNullable<Json>;
          pair_document_id: string;
          party_id: string;
          reason: string;
          side: string;
        };
        Update: {
          amount?: number;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          document_id?: string;
          id?: string;
          idempotency_key?: string;
          items?: NonNullable<Json>;
          pair_document_id?: string;
          party_id?: string;
          reason?: string;
          side?: string;
        };
        Relationships: [
          {
            foreignKeyName: "party_discounts_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_discounts_pair_document_id_fkey";
            columns: ["pair_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_discounts_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      party_documents: {
        Row: {
          created_at: string;
          created_by: string | null;
          file_name: string;
          id: string;
          kind: string;
          mime_type: string;
          notes: string;
          party_id: string;
          size_bytes: number;
          storage_path: string;
          updated_at: string;
          updated_by: string | null;
          valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          file_name: string;
          id?: string;
          kind: string;
          mime_type?: string;
          notes?: string;
          party_id: string;
          size_bytes?: number;
          storage_path: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_until?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          file_name?: string;
          id?: string;
          kind?: string;
          mime_type?: string;
          notes?: string;
          party_id?: string;
          size_bytes?: number;
          storage_path?: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "party_documents_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_documents_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_documents_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      party_offsets: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string;
          currency: string;
          documents: NonNullable<Json>;
          idempotency_key: string;
          note: string;
          parts: NonNullable<Json>;
          party_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by?: string;
          currency: string;
          documents: NonNullable<Json>;
          idempotency_key: string;
          note: string;
          parts: NonNullable<Json>;
          party_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string;
          currency?: string;
          documents?: NonNullable<Json>;
          idempotency_key?: string;
          note?: string;
          parts?: NonNullable<Json>;
          party_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "party_offsets_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      party_openings: {
        Row: {
          adjustment_id: string | null;
          amount: number;
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          document_id: string | null;
          id: string;
          idempotency_key: string;
          kind: string;
          note: string;
          opening_date: string;
          pair_document_id: string | null;
          party_id: string;
          side: string;
        };
        ComputedFields: never;
        Insert: {
          adjustment_id?: string | null;
          amount: number;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          document_id?: string | null;
          id?: string;
          idempotency_key: string;
          kind: string;
          note?: string;
          opening_date: string;
          pair_document_id?: string | null;
          party_id: string;
          side: string;
        };
        Update: {
          adjustment_id?: string | null;
          amount?: number;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          document_id?: string | null;
          id?: string;
          idempotency_key?: string;
          kind?: string;
          note?: string;
          opening_date?: string;
          pair_document_id?: string | null;
          party_id?: string;
          side?: string;
        };
        Relationships: [
          {
            foreignKeyName: "party_openings_adjustment_id_fkey";
            columns: ["adjustment_id"];
            isOneToOne: false;
            referencedRelation: "party_adjustments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_openings_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_openings_pair_document_id_fkey";
            columns: ["pair_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_openings_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      party_payout_accounts: {
        Row: {
          account_number: string;
          bank_name: string;
          branch: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          holder_name: string;
          iban: string;
          id: string;
          instapay_address: string;
          is_active: boolean;
          is_default: boolean;
          kind: string;
          label: string;
          notes: string;
          party_id: string;
          swift: string;
          updated_at: string;
          updated_by: string | null;
          wallet_number: string;
        };
        ComputedFields: never;
        Insert: {
          account_number?: string;
          bank_name?: string;
          branch?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          holder_name: string;
          iban?: string;
          id?: string;
          instapay_address?: string;
          is_active?: boolean;
          is_default?: boolean;
          kind: string;
          label?: string;
          notes?: string;
          party_id: string;
          swift?: string;
          updated_at?: string;
          updated_by?: string | null;
          wallet_number?: string;
        };
        Update: {
          account_number?: string;
          bank_name?: string;
          branch?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          holder_name?: string;
          iban?: string;
          id?: string;
          instapay_address?: string;
          is_active?: boolean;
          is_default?: boolean;
          kind?: string;
          label?: string;
          notes?: string;
          party_id?: string;
          swift?: string;
          updated_at?: string;
          updated_by?: string | null;
          wallet_number?: string;
        };
        Relationships: [
          {
            foreignKeyName: "party_payout_accounts_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_payout_accounts_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "party_payout_accounts_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "party_payout_accounts_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      party_wht: {
        Row: {
          apply_default: boolean;
          notice_mode: string;
          party_id: string;
          rate: number;
          updated_at: string;
          updated_by: string | null;
          vat_inclusive: boolean;
        };
        ComputedFields: never;
        Insert: {
          apply_default?: boolean;
          notice_mode?: string;
          party_id: string;
          rate?: number;
          updated_at?: string;
          updated_by?: string | null;
          vat_inclusive?: boolean;
        };
        Update: {
          apply_default?: boolean;
          notice_mode?: string;
          party_id?: string;
          rate?: number;
          updated_at?: string;
          updated_by?: string | null;
          vat_inclusive?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "party_wht_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: true;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_methods: {
        Row: {
          code: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          kind: string;
          name_ar: string;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          kind: string;
          name_ar: string;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          code?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          kind?: string;
          name_ar?: string;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payment_methods_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_methods_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_reminders: {
        Row: {
          booking_id: string;
          check_in: string;
          created_at: string;
          id: number;
          kind: string;
          notified_user: string | null;
          outstanding: number;
        };
        ComputedFields: never;
        Insert: {
          booking_id: string;
          check_in: string;
          created_at?: string;
          id?: never;
          kind: string;
          notified_user?: string | null;
          outstanding: number;
        };
        Update: {
          booking_id?: string;
          check_in?: string;
          created_at?: string;
          id?: never;
          kind?: string;
          notified_user?: string | null;
          outstanding?: number;
        };
        Relationships: [
          {
            foreignKeyName: "payment_reminders_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_reminders_notified_user_fkey";
            columns: ["notified_user"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_terms: {
        Row: {
          accommodation_id: string | null;
          arrival_account_id: string | null;
          created_at: string;
          created_by: string | null;
          hotel_max_pct: number;
          hotel_pay: string;
          id: string;
          min_prepay_pct: number;
          notes: string;
          party_id: string | null;
          supplier_schedule: NonNullable<Json>;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id?: string | null;
          arrival_account_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          hotel_max_pct?: number;
          hotel_pay?: string;
          id?: string;
          min_prepay_pct?: number;
          notes?: string;
          party_id?: string | null;
          supplier_schedule?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string | null;
          arrival_account_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          hotel_max_pct?: number;
          hotel_pay?: string;
          id?: string;
          min_prepay_pct?: number;
          notes?: string;
          party_id?: string | null;
          supplier_schedule?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payment_terms_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: true;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_terms_arrival_account_id_fkey";
            columns: ["arrival_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_terms_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: true;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      payments: {
        Row: {
          amount: number;
          bank_account_id: string | null;
          bank_ref: string;
          booking_id: string;
          client_id: string;
          created_at: string;
          id: string;
          idempotency_key: string;
          is_deposit: boolean;
          method: Database["public"]["Enums"]["payment_method"];
          paid_on: string;
          receipt_path: string | null;
          recorded_by: string;
          ref: string;
          rejection_reason: string | null;
          status: Database["public"]["Enums"]["payment_record_status"];
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          bank_account_id?: string | null;
          bank_ref?: string;
          booking_id: string;
          client_id: string;
          created_at?: string;
          id?: string;
          idempotency_key: string;
          is_deposit?: boolean;
          method: Database["public"]["Enums"]["payment_method"];
          paid_on: string;
          receipt_path?: string | null;
          recorded_by: string;
          ref: string;
          rejection_reason?: string | null;
          status?: Database["public"]["Enums"]["payment_record_status"];
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          amount?: number;
          bank_account_id?: string | null;
          bank_ref?: string;
          booking_id?: string;
          client_id?: string;
          created_at?: string;
          id?: string;
          idempotency_key?: string;
          is_deposit?: boolean;
          method?: Database["public"]["Enums"]["payment_method"];
          paid_on?: string;
          receipt_path?: string | null;
          recorded_by?: string;
          ref?: string;
          rejection_reason?: string | null;
          status?: Database["public"]["Enums"]["payment_record_status"];
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payments_bank_account_id_fkey";
            columns: ["bank_account_id"];
            isOneToOne: false;
            referencedRelation: "bank_account_balances";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_bank_account_id_fkey";
            columns: ["bank_account_id"];
            isOneToOne: false;
            referencedRelation: "bank_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "client_balances";
            referencedColumns: ["client_id"];
          },
          {
            foreignKeyName: "payments_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_recorded_by_fkey";
            columns: ["recorded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_verified_by_fkey";
            columns: ["verified_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payroll_adjustments: {
        Row: {
          amount: number;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          month: string;
          reason: string;
          run_id: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind: string;
          month: string;
          reason: string;
          run_id?: string | null;
          user_id: string;
        };
        Update: {
          amount?: number;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          month?: string;
          reason?: string;
          run_id?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payroll_adjustments_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: false;
            referencedRelation: "payroll_runs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payroll_adjustments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payroll_lines: {
        Row: {
          advance_recovery: number;
          allowance: number;
          base_salary: number;
          bonus: number;
          commission: number;
          deduction: number;
          document_id: string | null;
          id: string;
          net: number;
          run_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          advance_recovery?: number;
          allowance?: number;
          base_salary?: number;
          bonus?: number;
          commission?: number;
          deduction?: number;
          document_id?: string | null;
          id?: string;
          net: number;
          run_id: string;
          user_id: string;
        };
        Update: {
          advance_recovery?: number;
          allowance?: number;
          base_salary?: number;
          bonus?: number;
          commission?: number;
          deduction?: number;
          document_id?: string | null;
          id?: string;
          net?: number;
          run_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payroll_lines_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payroll_lines_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: false;
            referencedRelation: "payroll_runs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payroll_lines_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payroll_runs: {
        Row: {
          cancel_reason: string;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          created_by: string | null;
          entry_id: string | null;
          id: string;
          month: string;
          notes: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          cancel_reason?: string;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          entry_id?: string | null;
          id?: string;
          month: string;
          notes?: string;
          status?: string;
        };
        Update: {
          cancel_reason?: string;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          entry_id?: string | null;
          id?: string;
          month?: string;
          notes?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payroll_runs_entry_id_fkey";
            columns: ["entry_id"];
            isOneToOne: false;
            referencedRelation: "ledger_entries";
            referencedColumns: ["id"];
          },
        ];
      };
      price_approvals: {
        Row: {
          amend_fn: string | null;
          amend_why: string | null;
          base_sig: string | null;
          decided_at: string | null;
          decided_by: string | null;
          group_id: string | null;
          id: string;
          issues: string;
          kind: string;
          line: NonNullable<Json>;
          note: string;
          payload: Json | null;
          proposed: Json | null;
          reason: string;
          requested_at: string;
          requested_by: string | null;
          reservation_id: string;
          snapshot: NonNullable<Json>;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          amend_fn?: string | null;
          amend_why?: string | null;
          base_sig?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          group_id?: string | null;
          id?: string;
          issues?: string;
          kind?: string;
          line?: NonNullable<Json>;
          note?: string;
          payload?: Json | null;
          proposed?: Json | null;
          reason: string;
          requested_at?: string;
          requested_by?: string | null;
          reservation_id: string;
          snapshot?: NonNullable<Json>;
          status?: string;
        };
        Update: {
          amend_fn?: string | null;
          amend_why?: string | null;
          base_sig?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          group_id?: string | null;
          id?: string;
          issues?: string;
          kind?: string;
          line?: NonNullable<Json>;
          note?: string;
          payload?: Json | null;
          proposed?: Json | null;
          reason?: string;
          requested_at?: string;
          requested_by?: string | null;
          reservation_id?: string;
          snapshot?: NonNullable<Json>;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "price_approvals_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      price_held_sells: {
        Row: {
          asked_unit: number;
          created_at: string;
          done_at: string | null;
          extra_id: string;
          held_unit: number;
          id: string;
          reservation_id: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          asked_unit: number;
          created_at?: string;
          done_at?: string | null;
          extra_id: string;
          held_unit: number;
          id?: string;
          reservation_id: string;
          status?: string;
        };
        Update: {
          asked_unit?: number;
          created_at?: string;
          done_at?: string | null;
          extra_id?: string;
          held_unit?: number;
          id?: string;
          reservation_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "price_held_sells_extra_id_fkey";
            columns: ["extra_id"];
            isOneToOne: false;
            referencedRelation: "reservation_extras";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_held_sells_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      price_requests: {
        Row: {
          adults: number;
          assigned_to: string | null;
          check_in: string;
          check_out: string;
          children: number;
          client_id: string | null;
          created_at: string;
          destination: string;
          expected_volume: string;
          hotel_id: string | null;
          id: string;
          meal_plan: string;
          notes: string;
          ref: string;
          requested_by: string;
          requirements: string;
          responded_at: string | null;
          responded_by: string | null;
          response_deadline: string | null;
          response_notes: string;
          resulting_rate_id: string | null;
          room_type: string;
          rooms: number;
          status: Database["public"]["Enums"]["price_request_status"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          adults?: number;
          assigned_to?: string | null;
          check_in: string;
          check_out: string;
          children?: number;
          client_id?: string | null;
          created_at?: string;
          destination?: string;
          expected_volume?: string;
          hotel_id?: string | null;
          id?: string;
          meal_plan?: string;
          notes?: string;
          ref: string;
          requested_by: string;
          requirements?: string;
          responded_at?: string | null;
          responded_by?: string | null;
          response_deadline?: string | null;
          response_notes?: string;
          resulting_rate_id?: string | null;
          room_type: string;
          rooms?: number;
          status?: Database["public"]["Enums"]["price_request_status"];
          updated_at?: string;
        };
        Update: {
          adults?: number;
          assigned_to?: string | null;
          check_in?: string;
          check_out?: string;
          children?: number;
          client_id?: string | null;
          created_at?: string;
          destination?: string;
          expected_volume?: string;
          hotel_id?: string | null;
          id?: string;
          meal_plan?: string;
          notes?: string;
          ref?: string;
          requested_by?: string;
          requirements?: string;
          responded_at?: string | null;
          responded_by?: string | null;
          response_deadline?: string | null;
          response_notes?: string;
          resulting_rate_id?: string | null;
          room_type?: string;
          rooms?: number;
          status?: Database["public"]["Enums"]["price_request_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "price_requests_assigned_to_fkey";
            columns: ["assigned_to"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_requests_client_fk";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "client_balances";
            referencedColumns: ["client_id"];
          },
          {
            foreignKeyName: "price_requests_client_fk";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_requests_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotel_balances";
            referencedColumns: ["hotel_id"];
          },
          {
            foreignKeyName: "price_requests_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_requests_rate_fk";
            columns: ["resulting_rate_id"];
            isOneToOne: false;
            referencedRelation: "hotel_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_requests_responded_by_fkey";
            columns: ["responded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      pricing_request_options: {
        Row: {
          cost_rate_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_selected: boolean;
          notes: string;
          offer_valid_until: string;
          request_id: string;
          sell_rate_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          cost_rate_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_selected?: boolean;
          notes?: string;
          offer_valid_until: string;
          request_id: string;
          sell_rate_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          cost_rate_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_selected?: boolean;
          notes?: string;
          offer_valid_until?: string;
          request_id?: string;
          sell_rate_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pricing_request_options_cost_rate_id_fkey";
            columns: ["cost_rate_id"];
            isOneToOne: false;
            referencedRelation: "stay_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pricing_request_options_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pricing_request_options_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "pricing_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pricing_request_options_sell_rate_id_fkey";
            columns: ["sell_rate_id"];
            isOneToOne: false;
            referencedRelation: "stay_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pricing_request_options_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      pricing_requests: {
        Row: {
          accommodation_id: string | null;
          adults: number;
          assigned_to: string | null;
          check_in: string;
          check_out: string;
          children: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          customer_party_id: string | null;
          decided_at: string | null;
          decision_note: string;
          destination_id: string | null;
          hotel_name: string;
          id: string;
          meal_plan: string;
          needed_by: string | null;
          notes: string;
          ref: string;
          responded_at: string | null;
          rooms: NonNullable<Json>;
          status: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id?: string | null;
          adults?: number;
          assigned_to?: string | null;
          check_in: string;
          check_out: string;
          children?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          customer_party_id?: string | null;
          decided_at?: string | null;
          decision_note?: string;
          destination_id?: string | null;
          hotel_name?: string;
          id?: string;
          meal_plan?: string;
          needed_by?: string | null;
          notes?: string;
          ref: string;
          responded_at?: string | null;
          rooms?: NonNullable<Json>;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string | null;
          adults?: number;
          assigned_to?: string | null;
          check_in?: string;
          check_out?: string;
          children?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          customer_party_id?: string | null;
          decided_at?: string | null;
          decision_note?: string;
          destination_id?: string | null;
          hotel_name?: string;
          id?: string;
          meal_plan?: string;
          needed_by?: string | null;
          notes?: string;
          ref?: string;
          responded_at?: string | null;
          rooms?: NonNullable<Json>;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pricing_requests_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pricing_requests_assigned_to_fkey";
            columns: ["assigned_to"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pricing_requests_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pricing_requests_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "pricing_requests_customer_party_id_fkey";
            columns: ["customer_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pricing_requests_destination_id_fkey";
            columns: ["destination_id"];
            isOneToOne: false;
            referencedRelation: "destinations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pricing_requests_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_path: string;
          created_at: string;
          email: string;
          full_name: string;
          id: string;
          is_active: boolean;
          is_demo: boolean;
          job_title: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_path?: string;
          created_at?: string;
          email?: string;
          full_name?: string;
          id: string;
          is_active?: boolean;
          is_demo?: boolean;
          job_title?: string;
        };
        Update: {
          avatar_path?: string;
          created_at?: string;
          email?: string;
          full_name?: string;
          id?: string;
          is_active?: boolean;
          is_demo?: boolean;
          job_title?: string;
        };
        Relationships: [];
      };
      recurring_expenses: {
        Row: {
          amount: number;
          cash_account_id: string;
          cost_center_id: string | null;
          created_at: string;
          created_by: string | null;
          day_of_month: number;
          expense_account_id: string;
          id: string;
          is_active: boolean;
          last_month: string | null;
          name: string;
          payee: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          cash_account_id: string;
          cost_center_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          day_of_month?: number;
          expense_account_id: string;
          id?: string;
          is_active?: boolean;
          last_month?: string | null;
          name: string;
          payee?: string;
        };
        Update: {
          amount?: number;
          cash_account_id?: string;
          cost_center_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          day_of_month?: number;
          expense_account_id?: string;
          id?: string;
          is_active?: boolean;
          last_month?: string | null;
          name?: string;
          payee?: string;
        };
        Relationships: [
          {
            foreignKeyName: "recurring_expenses_cash_account_id_fkey";
            columns: ["cash_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recurring_expenses_cost_center_id_fkey";
            columns: ["cost_center_id"];
            isOneToOne: false;
            referencedRelation: "cost_centers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recurring_expenses_expense_account_id_fkey";
            columns: ["expense_account_id"];
            isOneToOne: false;
            referencedRelation: "ledger_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      request_replies_seen: {
        Row: {
          seen_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          seen_at?: string;
          user_id?: string;
        };
        Update: {
          seen_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      reservation_documents: {
        Row: {
          created_at: string;
          created_by: string | null;
          doc_kind: string;
          file_name: string;
          guest_name: string;
          guest_no: number;
          id: string;
          is_active: boolean;
          label: string;
          mime: string;
          removed_at: string | null;
          removed_by: string | null;
          requirement_id: string | null;
          reservation_id: string;
          size_bytes: number;
          storage_path: string;
          via: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          doc_kind?: string;
          file_name?: string;
          guest_name?: string;
          guest_no?: number;
          id?: string;
          is_active?: boolean;
          label?: string;
          mime?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          requirement_id?: string | null;
          reservation_id: string;
          size_bytes?: number;
          storage_path: string;
          via?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          doc_kind?: string;
          file_name?: string;
          guest_name?: string;
          guest_no?: number;
          id?: string;
          is_active?: boolean;
          label?: string;
          mime?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          requirement_id?: string | null;
          reservation_id?: string;
          size_bytes?: number;
          storage_path?: string;
          via?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_documents_requirement_id_fkey";
            columns: ["requirement_id"];
            isOneToOne: false;
            referencedRelation: "service_requirements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_documents_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          details: NonNullable<Json>;
          event: string;
          id: string;
          line_id: string | null;
          line_kind: string | null;
          reason: string;
          reservation_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          event: string;
          id?: string;
          line_id?: string | null;
          line_kind?: string | null;
          reason?: string;
          reservation_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          event?: string;
          id?: string;
          line_id?: string | null;
          line_kind?: string | null;
          reason?: string;
          reservation_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_events_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_extra_costs: {
        Row: {
          cancel_fee_cost: number;
          cost_note: string;
          cost_unit: number;
          created_at: string;
          created_by: string | null;
          extra_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          cancel_fee_cost?: number;
          cost_note?: string;
          cost_unit: number;
          created_at?: string;
          created_by?: string | null;
          extra_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          cancel_fee_cost?: number;
          cost_note?: string;
          cost_unit?: number;
          created_at?: string;
          created_by?: string | null;
          extra_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_extra_costs_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_extra_costs_extra_id_fkey";
            columns: ["extra_id"];
            isOneToOne: true;
            referencedRelation: "reservation_extras";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_extra_costs_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_extras: {
        Row: {
          cancel_fee: number;
          cancel_reason: string;
          cancelled_at: string | null;
          confirmation_no: string;
          confirmed_at: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          description: string;
          details: NonNullable<Json>;
          guest_names: string[];
          id: string;
          notes: string;
          persons: number;
          qty: number;
          reservation_id: string;
          sell_unit: number;
          service_date: string | null;
          service_kind: string | null;
          status: string;
          supplier_party_id: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          cancel_fee?: number;
          cancel_reason?: string;
          cancelled_at?: string | null;
          confirmation_no?: string;
          confirmed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          description: string;
          details?: NonNullable<Json>;
          guest_names?: string[];
          id?: string;
          notes?: string;
          persons?: number;
          qty: number;
          reservation_id: string;
          sell_unit: number;
          service_date?: string | null;
          service_kind?: string | null;
          status?: string;
          supplier_party_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          cancel_fee?: number;
          cancel_reason?: string;
          cancelled_at?: string | null;
          confirmation_no?: string;
          confirmed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          description?: string;
          details?: NonNullable<Json>;
          guest_names?: string[];
          id?: string;
          notes?: string;
          persons?: number;
          qty?: number;
          reservation_id?: string;
          sell_unit?: number;
          service_date?: string | null;
          service_kind?: string | null;
          status?: string;
          supplier_party_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_extras_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_extras_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "reservation_extras_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_extras_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_extras_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_guests: {
        Row: {
          age: number | null;
          created_at: string;
          created_by: string | null;
          extra_id: string | null;
          full_name: string;
          guest_type: string;
          id: string;
          notes: string;
          party_id: string | null;
          phone: string;
          reservation_id: string;
          room_no: number | null;
          room_type_id: string | null;
          sort_no: number;
          stay_id: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          age?: number | null;
          created_at?: string;
          created_by?: string | null;
          extra_id?: string | null;
          full_name: string;
          guest_type?: string;
          id?: string;
          notes?: string;
          party_id?: string | null;
          phone?: string;
          reservation_id: string;
          room_no?: number | null;
          room_type_id?: string | null;
          sort_no?: number;
          stay_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          age?: number | null;
          created_at?: string;
          created_by?: string | null;
          extra_id?: string | null;
          full_name?: string;
          guest_type?: string;
          id?: string;
          notes?: string;
          party_id?: string | null;
          phone?: string;
          reservation_id?: string;
          room_no?: number | null;
          room_type_id?: string | null;
          sort_no?: number;
          stay_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_guests_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_guests_extra_id_fkey";
            columns: ["extra_id"];
            isOneToOne: false;
            referencedRelation: "reservation_extras";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_guests_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_guests_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_guests_room_type_id_fkey";
            columns: ["room_type_id"];
            isOneToOne: false;
            referencedRelation: "room_types";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_guests_stay_id_fkey";
            columns: ["stay_id"];
            isOneToOne: false;
            referencedRelation: "reservation_stays";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_guests_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_helpers: {
        Row: {
          added_at: string;
          added_by: string | null;
          id: string;
          removed_at: string | null;
          removed_by: string | null;
          reservation_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          added_at?: string;
          added_by?: string | null;
          id?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          reservation_id: string;
          user_id: string;
        };
        Update: {
          added_at?: string;
          added_by?: string | null;
          id?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          reservation_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_helpers_added_by_fkey";
            columns: ["added_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_helpers_removed_by_fkey";
            columns: ["removed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_helpers_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_helpers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_payment_plans: {
        Row: {
          arrival_account_id: string | null;
          arrival_amount: number;
          collection_explicit: boolean;
          collection_supplier_id: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          debt_planned: number;
          debt_set_at: string | null;
          extra_planned: number;
          extra_set_at: string | null;
          extra_way: string | null;
          hotel_agreed: number | null;
          hotel_amount: number;
          hotel_assigned: number;
          hotel_document_id: string | null;
          hotel_paid_now: number;
          prepay_min: number;
          prepay_pct: number;
          reservation_id: string;
          total: number;
        };
        ComputedFields: never;
        Insert: {
          arrival_account_id?: string | null;
          arrival_amount?: number;
          collection_explicit?: boolean;
          collection_supplier_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          debt_planned?: number;
          debt_set_at?: string | null;
          extra_planned?: number;
          extra_set_at?: string | null;
          extra_way?: string | null;
          hotel_agreed?: number | null;
          hotel_amount?: number;
          hotel_assigned?: number;
          hotel_document_id?: string | null;
          hotel_paid_now?: number;
          prepay_min?: number;
          prepay_pct?: number;
          reservation_id: string;
          total: number;
        };
        Update: {
          arrival_account_id?: string | null;
          arrival_amount?: number;
          collection_explicit?: boolean;
          collection_supplier_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          debt_planned?: number;
          debt_set_at?: string | null;
          extra_planned?: number;
          extra_set_at?: string | null;
          extra_way?: string | null;
          hotel_agreed?: number | null;
          hotel_amount?: number;
          hotel_assigned?: number;
          hotel_document_id?: string | null;
          hotel_paid_now?: number;
          prepay_min?: number;
          prepay_pct?: number;
          reservation_id?: string;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_payment_plans_arrival_account_id_fkey";
            columns: ["arrival_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_payment_plans_hotel_document_id_fkey";
            columns: ["hotel_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_payment_plans_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: true;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_stay_costs: {
        Row: {
          addons: NonNullable<Json>;
          addons_cost: number;
          cancel_fee_cost: number;
          child_cost_total: number;
          child_cost_unit: number;
          cost_adjustment: number;
          cost_note: string;
          cost_rate_id: string | null;
          cost_source: string;
          created_at: string;
          created_by: string | null;
          free_cost_total: number;
          free_cost_unit: number;
          nightly_cost: NonNullable<Json>;
          room_cost_totals: NonNullable<Json>;
          room_costs: NonNullable<Json>;
          stay_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          addons?: NonNullable<Json>;
          addons_cost?: number;
          cancel_fee_cost?: number;
          child_cost_total?: number;
          child_cost_unit?: number;
          cost_adjustment?: number;
          cost_note?: string;
          cost_rate_id?: string | null;
          cost_source?: string;
          created_at?: string;
          created_by?: string | null;
          free_cost_total?: number;
          free_cost_unit?: number;
          nightly_cost?: NonNullable<Json>;
          room_cost_totals?: NonNullable<Json>;
          room_costs?: NonNullable<Json>;
          stay_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          addons?: NonNullable<Json>;
          addons_cost?: number;
          cancel_fee_cost?: number;
          child_cost_total?: number;
          child_cost_unit?: number;
          cost_adjustment?: number;
          cost_note?: string;
          cost_rate_id?: string | null;
          cost_source?: string;
          created_at?: string;
          created_by?: string | null;
          free_cost_total?: number;
          free_cost_unit?: number;
          nightly_cost?: NonNullable<Json>;
          room_cost_totals?: NonNullable<Json>;
          room_costs?: NonNullable<Json>;
          stay_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_stay_costs_cost_rate_id_fkey";
            columns: ["cost_rate_id"];
            isOneToOne: false;
            referencedRelation: "stay_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stay_costs_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stay_costs_stay_id_fkey";
            columns: ["stay_id"];
            isOneToOne: true;
            referencedRelation: "reservation_stays";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stay_costs_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_stay_rooms: {
        Row: {
          child_ages: NonNullable<Json>;
          created_at: string;
          created_by: string | null;
          guest_names: string[];
          guest_notes: string[];
          guest_phones: string[];
          id: string;
          min_total: number | null;
          nightly_sell: NonNullable<Json>;
          qty: number;
          room_type_code: string;
          room_type_id: string;
          sell_total: number;
          sell_unit: number;
          stay_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          child_ages?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          guest_names?: string[];
          guest_notes?: string[];
          guest_phones?: string[];
          id?: string;
          min_total?: number | null;
          nightly_sell?: NonNullable<Json>;
          qty: number;
          room_type_code: string;
          room_type_id: string;
          sell_total?: number;
          sell_unit: number;
          stay_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          child_ages?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          guest_names?: string[];
          guest_notes?: string[];
          guest_phones?: string[];
          id?: string;
          min_total?: number | null;
          nightly_sell?: NonNullable<Json>;
          qty?: number;
          room_type_code?: string;
          room_type_id?: string;
          sell_total?: number;
          sell_unit?: number;
          stay_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_stay_rooms_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stay_rooms_room_type_id_fkey";
            columns: ["room_type_id"];
            isOneToOne: false;
            referencedRelation: "room_types";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stay_rooms_stay_id_fkey";
            columns: ["stay_id"];
            isOneToOne: false;
            referencedRelation: "reservation_stays";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stay_rooms_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_stays: {
        Row: {
          accommodation_id: string;
          addons: NonNullable<Json>;
          addons_sell: number;
          adjustment_reason: string;
          cancel_fee: number;
          cancel_reason: string;
          cancelled_at: string | null;
          check_in: string;
          check_out: string;
          child_details: NonNullable<Json>;
          child_min_total: number | null;
          child_policy: Json | null;
          child_sell_total: number;
          child_sell_unit: number;
          children: number;
          confirmed_at: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          free_rooms: number;
          free_sell_total: number;
          free_sell_unit: number;
          hotel_confirmation_no: string;
          id: string;
          meal_plan: string;
          nights: number | null;
          notes: string;
          price_note: string;
          price_source: string;
          reservation_id: string;
          sell_adjustment: number;
          sell_rate_id: string | null;
          status: string;
          supplier_party_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id: string;
          addons?: NonNullable<Json>;
          addons_sell?: number;
          adjustment_reason?: string;
          cancel_fee?: number;
          cancel_reason?: string;
          cancelled_at?: string | null;
          check_in: string;
          check_out: string;
          child_details?: NonNullable<Json>;
          child_min_total?: number | null;
          child_policy?: Json | null;
          child_sell_total?: number;
          child_sell_unit?: number;
          children?: number;
          confirmed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          free_rooms?: number;
          free_sell_total?: number;
          free_sell_unit?: number;
          hotel_confirmation_no?: string;
          id?: string;
          meal_plan?: string;
          nights?: never;
          notes?: string;
          price_note?: string;
          price_source?: string;
          reservation_id: string;
          sell_adjustment?: number;
          sell_rate_id?: string | null;
          status?: string;
          supplier_party_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string;
          addons?: NonNullable<Json>;
          addons_sell?: number;
          adjustment_reason?: string;
          cancel_fee?: number;
          cancel_reason?: string;
          cancelled_at?: string | null;
          check_in?: string;
          check_out?: string;
          child_details?: NonNullable<Json>;
          child_min_total?: number | null;
          child_policy?: Json | null;
          child_sell_total?: number;
          child_sell_unit?: number;
          children?: number;
          confirmed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          free_rooms?: number;
          free_sell_total?: number;
          free_sell_unit?: number;
          hotel_confirmation_no?: string;
          id?: string;
          meal_plan?: string;
          nights?: never;
          notes?: string;
          price_note?: string;
          price_source?: string;
          reservation_id?: string;
          sell_adjustment?: number;
          sell_rate_id?: string | null;
          status?: string;
          supplier_party_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_stays_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stays_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stays_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "reservation_stays_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stays_sell_rate_id_fkey";
            columns: ["sell_rate_id"];
            isOneToOne: false;
            referencedRelation: "stay_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stays_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_stays_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_transfer_costs: {
        Row: {
          cancel_fee_cost: number;
          cost_adjustment: number;
          cost_note: string;
          cost_per_seat: number;
          cost_rate_id: string | null;
          cost_source: string;
          created_at: string;
          created_by: string | null;
          transfer_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          cancel_fee_cost?: number;
          cost_adjustment?: number;
          cost_note?: string;
          cost_per_seat: number;
          cost_rate_id?: string | null;
          cost_source?: string;
          created_at?: string;
          created_by?: string | null;
          transfer_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          cancel_fee_cost?: number;
          cost_adjustment?: number;
          cost_note?: string;
          cost_per_seat?: number;
          cost_rate_id?: string | null;
          cost_source?: string;
          created_at?: string;
          created_by?: string | null;
          transfer_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_transfer_costs_cost_rate_id_fkey";
            columns: ["cost_rate_id"];
            isOneToOne: false;
            referencedRelation: "transfer_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_transfer_costs_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_transfer_costs_transfer_id_fkey";
            columns: ["transfer_id"];
            isOneToOne: true;
            referencedRelation: "reservation_transfers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_transfer_costs_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_transfers: {
        Row: {
          adjustment_reason: string;
          cancel_fee: number;
          cancel_reason: string;
          cancelled_at: string | null;
          confirmation_no: string;
          confirmed_at: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          id: string;
          notes: string;
          price_note: string;
          price_source: string;
          reservation_id: string;
          route_from: string;
          route_to: string;
          seats: number;
          sell_adjustment: number;
          sell_per_seat: number;
          sell_rate_id: string | null;
          service_date: string;
          service_time: string | null;
          status: string;
          supplier_party_id: string;
          updated_at: string;
          updated_by: string | null;
          vehicle_type_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          adjustment_reason?: string;
          cancel_fee?: number;
          cancel_reason?: string;
          cancelled_at?: string | null;
          confirmation_no?: string;
          confirmed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          id?: string;
          notes?: string;
          price_note?: string;
          price_source?: string;
          reservation_id: string;
          route_from: string;
          route_to: string;
          seats: number;
          sell_adjustment?: number;
          sell_per_seat: number;
          sell_rate_id?: string | null;
          service_date: string;
          service_time?: string | null;
          status?: string;
          supplier_party_id: string;
          updated_at?: string;
          updated_by?: string | null;
          vehicle_type_id?: string | null;
        };
        Update: {
          adjustment_reason?: string;
          cancel_fee?: number;
          cancel_reason?: string;
          cancelled_at?: string | null;
          confirmation_no?: string;
          confirmed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          notes?: string;
          price_note?: string;
          price_source?: string;
          reservation_id?: string;
          route_from?: string;
          route_to?: string;
          seats?: number;
          sell_adjustment?: number;
          sell_per_seat?: number;
          sell_rate_id?: string | null;
          service_date?: string;
          service_time?: string | null;
          status?: string;
          supplier_party_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          vehicle_type_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_transfers_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_transfers_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "reservation_transfers_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_transfers_sell_rate_id_fkey";
            columns: ["sell_rate_id"];
            isOneToOne: false;
            referencedRelation: "transfer_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_transfers_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_transfers_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_transfers_vehicle_type_id_fkey";
            columns: ["vehicle_type_id"];
            isOneToOne: false;
            referencedRelation: "vehicle_types";
            referencedColumns: ["id"];
          },
        ];
      };
      reservations: {
        Row: {
          adults: number;
          cancel_reason: string;
          cancelled_at: string | null;
          cancelled_by: string | null;
          children: number;
          created_at: string;
          created_by: string | null;
          customer_due_date: string | null;
          customer_party_id: string;
          customer_pay_way: string;
          group_id: string | null;
          id: string;
          late_entry_at: string | null;
          late_entry_by: string | null;
          late_entry_note: string | null;
          lead_guest: string;
          legacy_ref: string | null;
          notes: string;
          ops_notes: string;
          owner_id: string | null;
          part_no: number | null;
          party_size: Json | null;
          pricing_request_id: string | null;
          ref: string;
          sold_by: string | null;
          source: string;
          sourced_by: string | null;
          status: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          adults?: number;
          cancel_reason?: string;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          children?: number;
          created_at?: string;
          created_by?: string | null;
          customer_due_date?: string | null;
          customer_party_id: string;
          customer_pay_way?: string;
          group_id?: string | null;
          id?: string;
          late_entry_at?: string | null;
          late_entry_by?: string | null;
          late_entry_note?: string | null;
          lead_guest?: string;
          legacy_ref?: string | null;
          notes?: string;
          ops_notes?: string;
          owner_id?: string | null;
          part_no?: number | null;
          party_size?: Json | null;
          pricing_request_id?: string | null;
          ref: string;
          sold_by?: string | null;
          source?: string;
          sourced_by?: string | null;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          adults?: number;
          cancel_reason?: string;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          children?: number;
          created_at?: string;
          created_by?: string | null;
          customer_due_date?: string | null;
          customer_party_id?: string;
          customer_pay_way?: string;
          group_id?: string | null;
          id?: string;
          late_entry_at?: string | null;
          late_entry_by?: string | null;
          late_entry_note?: string | null;
          lead_guest?: string;
          legacy_ref?: string | null;
          notes?: string;
          ops_notes?: string;
          owner_id?: string | null;
          part_no?: number | null;
          party_size?: Json | null;
          pricing_request_id?: string | null;
          ref?: string;
          sold_by?: string | null;
          source?: string;
          sourced_by?: string | null;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservations_cancelled_by_fkey";
            columns: ["cancelled_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_customer_party_id_fkey";
            columns: ["customer_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "booking_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_late_entry_by_fkey";
            columns: ["late_entry_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_pricing_request_id_fkey";
            columns: ["pricing_request_id"];
            isOneToOne: false;
            referencedRelation: "pricing_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_sold_by_fkey";
            columns: ["sold_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_sourced_by_fkey";
            columns: ["sourced_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      room_allotments: {
        Row: {
          accommodation_id: string;
          allot_date: string;
          created_at: string;
          created_by: string | null;
          note: string;
          room_type_id: string;
          rooms: number;
          stop_sale: boolean;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id: string;
          allot_date: string;
          created_at?: string;
          created_by?: string | null;
          note?: string;
          room_type_id: string;
          rooms?: number;
          stop_sale?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string;
          allot_date?: string;
          created_at?: string;
          created_by?: string | null;
          note?: string;
          room_type_id?: string;
          rooms?: number;
          stop_sale?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "room_allotments_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "room_allotments_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "room_allotments_room_type_id_fkey";
            columns: ["room_type_id"];
            isOneToOne: false;
            referencedRelation: "room_types";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "room_allotments_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      room_early_exit_requests: {
        Row: {
          created_at: string;
          created_by: string | null;
          currency: string;
          customer_fee: number;
          cut_cost: number | null;
          cut_sell: number;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string;
          hotel_fee: number;
          id: string;
          new_out: string;
          nights_cut: number;
          nights_used: number;
          old_out: string;
          paid: number;
          reason: string;
          refund: Json | null;
          refund_amount: number;
          refund_ref: string | null;
          reservation_id: string;
          room_type_id: string;
          status: string;
          unit_idx: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          currency: string;
          customer_fee?: number;
          cut_cost?: number | null;
          cut_sell?: number;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          hotel_fee?: number;
          id?: string;
          new_out: string;
          nights_cut: number;
          nights_used: number;
          old_out: string;
          paid?: number;
          reason: string;
          refund?: Json | null;
          refund_amount?: number;
          refund_ref?: string | null;
          reservation_id: string;
          room_type_id: string;
          status?: string;
          unit_idx: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          customer_fee?: number;
          cut_cost?: number | null;
          cut_sell?: number;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          hotel_fee?: number;
          id?: string;
          new_out?: string;
          nights_cut?: number;
          nights_used?: number;
          old_out?: string;
          paid?: number;
          reason?: string;
          refund?: Json | null;
          refund_amount?: number;
          refund_ref?: string | null;
          reservation_id?: string;
          room_type_id?: string;
          status?: string;
          unit_idx?: number;
        };
        Relationships: [
          {
            foreignKeyName: "room_early_exit_requests_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      room_noshow_requests: {
        Row: {
          created_at: string;
          created_by: string | null;
          currency: string;
          customer_fee: number;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string;
          hotel_fee: number;
          id: string;
          kept_sell: number;
          new_total: number;
          ns_cost: number | null;
          ns_sell: number;
          owes: number;
          paid: number;
          pay_date: string | null;
          pay_way: string;
          postponed: NonNullable<Json>;
          reason: string;
          refund: Json | null;
          refund_amount: number;
          reservation_id: string;
          rooms: NonNullable<Json>;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          currency: string;
          customer_fee?: number;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          hotel_fee?: number;
          id?: string;
          kept_sell: number;
          new_total?: number;
          ns_cost?: number | null;
          ns_sell: number;
          owes?: number;
          paid: number;
          pay_date?: string | null;
          pay_way?: string;
          postponed?: NonNullable<Json>;
          reason: string;
          refund?: Json | null;
          refund_amount?: number;
          reservation_id: string;
          rooms: NonNullable<Json>;
          status?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          customer_fee?: number;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          hotel_fee?: number;
          id?: string;
          kept_sell?: number;
          new_total?: number;
          ns_cost?: number | null;
          ns_sell?: number;
          owes?: number;
          paid?: number;
          pay_date?: string | null;
          pay_way?: string;
          postponed?: NonNullable<Json>;
          reason?: string;
          refund?: Json | null;
          refund_amount?: number;
          reservation_id?: string;
          rooms?: NonNullable<Json>;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "room_noshow_requests_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      room_types: {
        Row: {
          base_occupancy: number;
          code: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          max_children: number;
          name_ar: string;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          base_occupancy: number;
          code: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          max_children?: number;
          name_ar: string;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          base_occupancy?: number;
          code?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          max_children?: number;
          name_ar?: string;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "room_types_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "room_types_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      service_offer_costs: {
        Row: {
          cost: number;
          created_at: string;
          created_by: string | null;
          offer_id: string;
          program_cost: NonNullable<Json>;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          cost: number;
          created_at?: string;
          created_by?: string | null;
          offer_id: string;
          program_cost?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          cost?: number;
          created_at?: string;
          created_by?: string | null;
          offer_id?: string;
          program_cost?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "service_offer_costs_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: true;
            referencedRelation: "service_offers";
            referencedColumns: ["id"];
          },
        ];
      };
      service_offers: {
        Row: {
          created_at: string;
          created_by: string | null;
          currency: string;
          details: NonNullable<Json>;
          id: string;
          is_active: boolean;
          kind: string;
          min_sell_price: number | null;
          notes: string;
          pricing: string;
          program: NonNullable<Json>;
          sell_price: number;
          supplier_party_id: string;
          title: string;
          updated_at: string;
          updated_by: string | null;
          valid_from: string | null;
          valid_to: string | null;
          web: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          currency: string;
          details?: NonNullable<Json>;
          id?: string;
          is_active?: boolean;
          kind: string;
          min_sell_price?: number | null;
          notes?: string;
          pricing?: string;
          program?: NonNullable<Json>;
          sell_price: number;
          supplier_party_id: string;
          title: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_from?: string | null;
          valid_to?: string | null;
          web?: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          details?: NonNullable<Json>;
          id?: string;
          is_active?: boolean;
          kind?: string;
          min_sell_price?: number | null;
          notes?: string;
          pricing?: string;
          program?: NonNullable<Json>;
          sell_price?: number;
          supplier_party_id?: string;
          title?: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_from?: string | null;
          valid_to?: string | null;
          web?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "service_offers_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "service_offers_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      service_requirements: {
        Row: {
          accommodation_id: string | null;
          country: string;
          created_at: string;
          created_by: string | null;
          hint: string;
          id: string;
          is_active: boolean;
          kind: string;
          label: string;
          party_id: string | null;
          per: string;
          required: boolean;
          sort_no: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id?: string | null;
          country?: string;
          created_at?: string;
          created_by?: string | null;
          hint?: string;
          id?: string;
          is_active?: boolean;
          kind: string;
          label: string;
          party_id?: string | null;
          per?: string;
          required?: boolean;
          sort_no?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string | null;
          country?: string;
          created_at?: string;
          created_by?: string | null;
          hint?: string;
          id?: string;
          is_active?: boolean;
          kind?: string;
          label?: string;
          party_id?: string | null;
          per?: string;
          required?: boolean;
          sort_no?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "service_requirements_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_requirements_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      staff_advances: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string | null;
          document_id: string;
          given_on: string;
          id: string;
          installment: number;
          reason: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by?: string | null;
          document_id: string;
          given_on: string;
          id?: string;
          installment: number;
          reason?: string;
          user_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string | null;
          document_id?: string;
          given_on?: string;
          id?: string;
          installment?: number;
          reason?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_advances_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: true;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "staff_advances_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      staff_custodies: {
        Row: {
          advance_id: string | null;
          amount: number;
          close_note: string;
          closed_at: string | null;
          closed_by: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          document_id: string | null;
          due_on: string;
          entry_id: string | null;
          given_on: string | null;
          id: string;
          purpose: string;
          ref: string;
          request_id: string;
          status: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          advance_id?: string | null;
          amount: number;
          close_note?: string;
          closed_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          document_id?: string | null;
          due_on: string;
          entry_id?: string | null;
          given_on?: string | null;
          id?: string;
          purpose: string;
          ref: string;
          request_id: string;
          status?: string;
          user_id: string;
        };
        Update: {
          advance_id?: string | null;
          amount?: number;
          close_note?: string;
          closed_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          document_id?: string | null;
          due_on?: string;
          entry_id?: string | null;
          given_on?: string | null;
          id?: string;
          purpose?: string;
          ref?: string;
          request_id?: string;
          status?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_custodies_advance_id_fkey";
            columns: ["advance_id"];
            isOneToOne: false;
            referencedRelation: "staff_advances";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "staff_custodies_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "staff_custodies_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "staff_custodies_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: true;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "staff_custodies_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: true;
            referencedRelation: "transfer_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "staff_custodies_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      staff_pay: {
        Row: {
          allowance: number;
          base_salary: number;
          commission_by_kind: NonNullable<Json>;
          commission_pct: number;
          is_active: boolean;
          notes: string;
          updated_at: string;
          updated_by: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          allowance?: number;
          base_salary?: number;
          commission_by_kind?: NonNullable<Json>;
          commission_pct?: number;
          is_active?: boolean;
          notes?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id: string;
        };
        Update: {
          allowance?: number;
          base_salary?: number;
          commission_by_kind?: NonNullable<Json>;
          commission_pct?: number;
          is_active?: boolean;
          notes?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_pay_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      stay_rate_dates: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          min_price: number | null;
          note: string;
          price: number;
          rate_date: string;
          rate_id: string;
          room_type_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          min_price?: number | null;
          note?: string;
          price: number;
          rate_date: string;
          rate_id: string;
          room_type_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          min_price?: number | null;
          note?: string;
          price?: number;
          rate_date?: string;
          rate_id?: string;
          room_type_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "stay_rate_dates_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rate_dates_rate_id_fkey";
            columns: ["rate_id"];
            isOneToOne: false;
            referencedRelation: "stay_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rate_dates_room_type_id_fkey";
            columns: ["room_type_id"];
            isOneToOne: false;
            referencedRelation: "room_types";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rate_dates_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      stay_rate_rooms: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          min_weekday_price: number | null;
          min_weekend_price: number | null;
          rate_id: string;
          room_type_id: string;
          updated_at: string;
          updated_by: string | null;
          weekday_price: number;
          weekend_price: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          min_weekday_price?: number | null;
          min_weekend_price?: number | null;
          rate_id: string;
          room_type_id: string;
          updated_at?: string;
          updated_by?: string | null;
          weekday_price: number;
          weekend_price?: number | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          min_weekday_price?: number | null;
          min_weekend_price?: number | null;
          rate_id?: string;
          room_type_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          weekday_price?: number;
          weekend_price?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "stay_rate_rooms_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rate_rooms_rate_id_fkey";
            columns: ["rate_id"];
            isOneToOne: false;
            referencedRelation: "stay_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rate_rooms_room_type_id_fkey";
            columns: ["room_type_id"];
            isOneToOne: false;
            referencedRelation: "room_types";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rate_rooms_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      stay_rates: {
        Row: {
          accommodation_id: string;
          category_id: string | null;
          child_bands: NonNullable<Json>;
          child_min_price: number | null;
          child_min_weekend_price: number | null;
          child_price: number | null;
          child_weekend_price: number | null;
          cost_rate_id: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          customer_party_id: string | null;
          id: string;
          kind: string;
          meal_plan: string;
          notes: string;
          source: string;
          source_request_id: string | null;
          status: string;
          supplier_party_id: string | null;
          updated_at: string;
          updated_by: string | null;
          valid_from: string;
          valid_to: string;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id: string;
          category_id?: string | null;
          child_bands?: NonNullable<Json>;
          child_min_price?: number | null;
          child_min_weekend_price?: number | null;
          child_price?: number | null;
          child_weekend_price?: number | null;
          cost_rate_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          customer_party_id?: string | null;
          id?: string;
          kind: string;
          meal_plan?: string;
          notes?: string;
          source?: string;
          source_request_id?: string | null;
          status?: string;
          supplier_party_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          valid_from: string;
          valid_to: string;
        };
        Update: {
          accommodation_id?: string;
          category_id?: string | null;
          child_bands?: NonNullable<Json>;
          child_min_price?: number | null;
          child_min_weekend_price?: number | null;
          child_price?: number | null;
          child_weekend_price?: number | null;
          cost_rate_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          customer_party_id?: string | null;
          id?: string;
          kind?: string;
          meal_plan?: string;
          notes?: string;
          source?: string;
          source_request_id?: string | null;
          status?: string;
          supplier_party_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          valid_from?: string;
          valid_to?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stay_rates_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rates_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "party_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rates_cost_rate_id_fkey";
            columns: ["cost_rate_id"];
            isOneToOne: false;
            referencedRelation: "stay_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rates_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rates_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "stay_rates_customer_party_id_fkey";
            columns: ["customer_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rates_source_request_fk";
            columns: ["source_request_id"];
            isOneToOne: false;
            referencedRelation: "pricing_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rates_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_rates_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      strat_alert_settings: {
        Row: {
          enabled: boolean;
          kind: string;
          settings: NonNullable<Json>;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          enabled?: boolean;
          kind: string;
          settings: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          enabled?: boolean;
          kind?: string;
          settings?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "strat_alert_settings_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      strat_decisions: {
        Row: {
          alert_kind: string;
          alert_snapshot: Json | null;
          assignee: string | null;
          closed_at: string | null;
          closed_by: string | null;
          created_at: string;
          created_by: string | null;
          decision: string;
          id: string;
          outcome: string | null;
          review_on: string;
          status: string;
          subject_key: string;
          subject_label: string;
        };
        ComputedFields: never;
        Insert: {
          alert_kind: string;
          alert_snapshot?: Json | null;
          assignee?: string | null;
          closed_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          decision: string;
          id?: string;
          outcome?: string | null;
          review_on: string;
          status?: string;
          subject_key?: string;
          subject_label?: string;
        };
        Update: {
          alert_kind?: string;
          alert_snapshot?: Json | null;
          assignee?: string | null;
          closed_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          decision?: string;
          id?: string;
          outcome?: string | null;
          review_on?: string;
          status?: string;
          subject_key?: string;
          subject_label?: string;
        };
        Relationships: [
          {
            foreignKeyName: "strat_decisions_assignee_fkey";
            columns: ["assignee"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "strat_decisions_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "strat_decisions_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      strat_notices: {
        Row: {
          key: string;
          kind: string;
          sent_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          key: string;
          kind: string;
          sent_at?: string;
          user_id: string;
        };
        Update: {
          key?: string;
          kind?: string;
          sent_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "strat_notices_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      strat_plan_versions: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          content: NonNullable<Json>;
          content_hash: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          plan_id: string;
          reason: string | null;
          status: string;
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          content?: NonNullable<Json>;
          content_hash?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          plan_id: string;
          reason?: string | null;
          status?: string;
          updated_at?: string;
          version: number;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          content?: NonNullable<Json>;
          content_hash?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          plan_id?: string;
          reason?: string | null;
          status?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "strat_plan_versions_approved_by_fkey";
            columns: ["approved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "strat_plan_versions_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "strat_plan_versions_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "strat_plans";
            referencedColumns: ["id"];
          },
        ];
      };
      strat_plans: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          period_from: string;
          period_to: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name: string;
          period_from: string;
          period_to: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name?: string;
          period_from?: string;
          period_to?: string;
        };
        Relationships: [
          {
            foreignKeyName: "strat_plans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      strat_snapshots: {
        Row: {
          data: NonNullable<Json>;
          frozen_at: string;
          frozen_by: string | null;
          month: string;
          reason: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          data: NonNullable<Json>;
          frozen_at?: string;
          frozen_by?: string | null;
          month: string;
          reason?: string | null;
          version: number;
        };
        Update: {
          data?: NonNullable<Json>;
          frozen_at?: string;
          frozen_by?: string | null;
          month?: string;
          reason?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "strat_snapshots_frozen_by_fkey";
            columns: ["frozen_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      strat_vision: {
        Row: {
          id: boolean;
          mission: string;
          updated_at: string;
          updated_by: string | null;
          values: string[];
          vision: string;
        };
        ComputedFields: never;
        Insert: {
          id?: boolean;
          mission?: string;
          updated_at?: string;
          updated_by?: string | null;
          values?: string[];
          vision?: string;
        };
        Update: {
          id?: boolean;
          mission?: string;
          updated_at?: string;
          updated_by?: string | null;
          values?: string[];
          vision?: string;
        };
        Relationships: [];
      };
      supplier_bill_lines: {
        Row: {
          billed: number;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string;
          expected: number | null;
          id: string;
          invoice_id: string;
          line_id: string;
          line_kind: string;
          reservation_id: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          billed: number;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          expected?: number | null;
          id?: string;
          invoice_id: string;
          line_id: string;
          line_kind: string;
          reservation_id: string;
          status: string;
        };
        Update: {
          billed?: number;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          expected?: number | null;
          id?: string;
          invoice_id?: string;
          line_id?: string;
          line_kind?: string;
          reservation_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_bill_lines_invoice_id_fkey";
            columns: ["invoice_id"];
            isOneToOne: false;
            referencedRelation: "supplier_bills";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_bill_lines_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_bills: {
        Row: {
          cancel_reason: string;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          file_path: string;
          id: string;
          idempotency_key: string | null;
          invoice_date: string;
          invoice_no: string;
          notes: string;
          ref: string;
          status: string;
          supplier_party_id: string;
          total: number;
        };
        ComputedFields: never;
        Insert: {
          cancel_reason?: string;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          file_path?: string;
          id?: string;
          idempotency_key?: string | null;
          invoice_date: string;
          invoice_no: string;
          notes?: string;
          ref: string;
          status?: string;
          supplier_party_id: string;
          total: number;
        };
        Update: {
          cancel_reason?: string;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          file_path?: string;
          id?: string;
          idempotency_key?: string | null;
          invoice_date?: string;
          invoice_no?: string;
          notes?: string;
          ref?: string;
          status?: string;
          supplier_party_id?: string;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_bills_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_cheque_events: {
        Row: {
          actor: string | null;
          at: string;
          cheque_id: string;
          details: NonNullable<Json>;
          event: string;
          id: number;
          note: string;
        };
        ComputedFields: never;
        Insert: {
          actor?: string | null;
          at?: string;
          cheque_id: string;
          details?: NonNullable<Json>;
          event: string;
          id?: never;
          note?: string;
        };
        Update: {
          actor?: string | null;
          at?: string;
          cheque_id?: string;
          details?: NonNullable<Json>;
          event?: string;
          id?: never;
          note?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_cheque_events_cheque_id_fkey";
            columns: ["cheque_id"];
            isOneToOne: false;
            referencedRelation: "supplier_cheques";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_cheques: {
        Row: {
          account_id: string | null;
          amount: number;
          bank_name: string;
          book_id: string | null;
          bounce_count: number;
          bounce_note: string | null;
          bounce_way: string | null;
          bounced_on: string | null;
          cheque_no: string;
          clear_key: string;
          cleared_on: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          customer_cheque_id: string | null;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string | null;
          document_id: string | null;
          due_date: string;
          id: string;
          kind: string;
          last_alert: string | null;
          leaf: number | null;
          note: string;
          party_id: string;
          payee: string;
          ref: string;
          reservation_id: string | null;
          status: string;
          status_note: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account_id?: string | null;
          amount: number;
          bank_name?: string;
          book_id?: string | null;
          bounce_count?: number;
          bounce_note?: string | null;
          bounce_way?: string | null;
          bounced_on?: string | null;
          cheque_no: string;
          clear_key?: string;
          cleared_on?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          customer_cheque_id?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          document_id?: string | null;
          due_date: string;
          id?: string;
          kind: string;
          last_alert?: string | null;
          leaf?: number | null;
          note?: string;
          party_id: string;
          payee?: string;
          ref: string;
          reservation_id?: string | null;
          status?: string;
          status_note?: string | null;
          updated_at?: string;
        };
        Update: {
          account_id?: string | null;
          amount?: number;
          bank_name?: string;
          book_id?: string | null;
          bounce_count?: number;
          bounce_note?: string | null;
          bounce_way?: string | null;
          bounced_on?: string | null;
          cheque_no?: string;
          clear_key?: string;
          cleared_on?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          customer_cheque_id?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          document_id?: string | null;
          due_date?: string;
          id?: string;
          kind?: string;
          last_alert?: string | null;
          leaf?: number | null;
          note?: string;
          party_id?: string;
          payee?: string;
          ref?: string;
          reservation_id?: string | null;
          status?: string;
          status_note?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_cheques_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_cheques_book_id_fkey";
            columns: ["book_id"];
            isOneToOne: false;
            referencedRelation: "cheque_books";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_cheques_customer_cheque_id_fkey";
            columns: ["customer_cheque_id"];
            isOneToOne: false;
            referencedRelation: "customer_cheques";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_cheques_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_cheques_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_cheques_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_collect_parts: {
        Row: {
          amount: number;
          collected_on: string;
          cost_part: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          direct_document_id: string | null;
          extra: number;
          id: string;
          note: string;
          receipt_document_id: string | null;
          reservation_id: string;
          supplier_document_id: string | null;
          units: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          collected_on: string;
          cost_part?: number;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          direct_document_id?: string | null;
          extra?: number;
          id?: string;
          note?: string;
          receipt_document_id?: string | null;
          reservation_id: string;
          supplier_document_id?: string | null;
          units?: NonNullable<Json>;
        };
        Update: {
          amount?: number;
          collected_on?: string;
          cost_part?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          direct_document_id?: string | null;
          extra?: number;
          id?: string;
          note?: string;
          receipt_document_id?: string | null;
          reservation_id?: string;
          supplier_document_id?: string | null;
          units?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_collect_parts_direct_document_id_fkey";
            columns: ["direct_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_collect_parts_receipt_document_id_fkey";
            columns: ["receipt_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_collect_parts_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_collect_parts_supplier_document_id_fkey";
            columns: ["supplier_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_insurance_uses: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          idempotency_key: string;
          items: NonNullable<Json>;
          party_id: string;
          pool: string;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          idempotency_key: string;
          items: NonNullable<Json>;
          party_id: string;
          pool?: string;
          reason: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          idempotency_key?: string;
          items?: NonNullable<Json>;
          party_id?: string;
          pool?: string;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_insurance_uses_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_insurance_uses_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_invoice_bookings: {
        Row: {
          booking_id: string;
          invoice_id: string;
          owed: number;
        };
        ComputedFields: never;
        Insert: {
          booking_id: string;
          invoice_id: string;
          owed: number;
        };
        Update: {
          booking_id?: string;
          invoice_id?: string;
          owed?: number;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_invoice_bookings_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_invoice_bookings_invoice_id_fkey";
            columns: ["invoice_id"];
            isOneToOne: false;
            referencedRelation: "supplier_invoices";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_invoices: {
        Row: {
          amount: number;
          attachment_path: string | null;
          created_at: string;
          currency: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string | null;
          due_date: string | null;
          expected_amount: number;
          hotel_id: string;
          id: string;
          invoice_date: string;
          invoice_no: string;
          notes: string;
          recorded_by: string | null;
          status: Database["public"]["Enums"]["supplier_invoice_status"];
          variance: number | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          attachment_path?: string | null;
          created_at?: string;
          currency?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          due_date?: string | null;
          expected_amount: number;
          hotel_id: string;
          id?: string;
          invoice_date: string;
          invoice_no: string;
          notes?: string;
          recorded_by?: string | null;
          status: Database["public"]["Enums"]["supplier_invoice_status"];
          variance?: never;
        };
        Update: {
          amount?: number;
          attachment_path?: string | null;
          created_at?: string;
          currency?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          due_date?: string | null;
          expected_amount?: number;
          hotel_id?: string;
          id?: string;
          invoice_date?: string;
          invoice_no?: string;
          notes?: string;
          recorded_by?: string | null;
          status?: Database["public"]["Enums"]["supplier_invoice_status"];
          variance?: never;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_invoices_decided_by_fkey";
            columns: ["decided_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_invoices_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotel_balances";
            referencedColumns: ["hotel_id"];
          },
          {
            foreignKeyName: "supplier_invoices_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_invoices_recorded_by_fkey";
            columns: ["recorded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_links: {
        Row: {
          created_at: string;
          created_by: string | null;
          expires_at: string;
          opened_at: string | null;
          reservation_id: string;
          revoked_at: string | null;
          submitted_at: string | null;
          token: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          expires_at?: string;
          opened_at?: string | null;
          reservation_id: string;
          revoked_at?: string | null;
          submitted_at?: string | null;
          token: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          expires_at?: string;
          opened_at?: string | null;
          reservation_id?: string;
          revoked_at?: string | null;
          submitted_at?: string | null;
          token?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_links_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_offset_log: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          document_id: string;
          id: string;
          kind: string;
          note: string;
          source_reservation_id: string | null;
          supplier_party_id: string;
          target_reservation_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          document_id: string;
          id?: string;
          kind: string;
          note?: string;
          source_reservation_id?: string | null;
          supplier_party_id: string;
          target_reservation_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          document_id?: string;
          id?: string;
          kind?: string;
          note?: string;
          source_reservation_id?: string | null;
          supplier_party_id?: string;
          target_reservation_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_offset_log_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_offset_log_source_reservation_id_fkey";
            columns: ["source_reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_offset_log_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_offset_log_target_reservation_id_fkey";
            columns: ["target_reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_pool_backs: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          document_id: string;
          idempotency_key: string;
          party_id: string;
          pool: string;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          document_id: string;
          idempotency_key: string;
          party_id: string;
          pool: string;
          reason: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          document_id?: string;
          idempotency_key?: string;
          party_id?: string;
          pool?: string;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_pool_backs_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_pool_backs_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_pool_backs_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_portal_comments: {
        Row: {
          author: string;
          author_name: string;
          body: string;
          created_at: string;
          files: NonNullable<Json>;
          id: string;
          link_id: string;
          parent_id: string | null;
          party_id: string;
          ref: string;
          scope: string;
          staff_id: string | null;
          status: string;
          status_at: string | null;
          status_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          author: string;
          author_name?: string;
          body: string;
          created_at?: string;
          files?: NonNullable<Json>;
          id?: string;
          link_id: string;
          parent_id?: string | null;
          party_id: string;
          ref?: string;
          scope?: string;
          staff_id?: string | null;
          status?: string;
          status_at?: string | null;
          status_by?: string | null;
        };
        Update: {
          author?: string;
          author_name?: string;
          body?: string;
          created_at?: string;
          files?: NonNullable<Json>;
          id?: string;
          link_id?: string;
          parent_id?: string | null;
          party_id?: string;
          ref?: string;
          scope?: string;
          staff_id?: string | null;
          status?: string;
          status_at?: string | null;
          status_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_portal_comments_link_id_fkey";
            columns: ["link_id"];
            isOneToOne: false;
            referencedRelation: "supplier_portal_links";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_portal_comments_parent_id_fkey";
            columns: ["parent_id"];
            isOneToOne: false;
            referencedRelation: "supplier_portal_comments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_portal_comments_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_portal_links: {
        Row: {
          created_at: string;
          created_by: string;
          currency: string;
          expires_at: string;
          id: string;
          last_viewed_at: string | null;
          note: string;
          party_id: string;
          period_from: string | null;
          period_to: string | null;
          replaced_by: string | null;
          revoke_reason: string | null;
          revoked_at: string | null;
          revoked_by: string | null;
          side: string;
          snapshot: NonNullable<Json>;
          token_hash: string;
          views: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string;
          currency: string;
          expires_at: string;
          id?: string;
          last_viewed_at?: string | null;
          note?: string;
          party_id: string;
          period_from?: string | null;
          period_to?: string | null;
          replaced_by?: string | null;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          side?: string;
          snapshot: NonNullable<Json>;
          token_hash: string;
          views?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          currency?: string;
          expires_at?: string;
          id?: string;
          last_viewed_at?: string | null;
          note?: string;
          party_id?: string;
          period_from?: string | null;
          period_to?: string | null;
          replaced_by?: string | null;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          side?: string;
          snapshot?: NonNullable<Json>;
          token_hash?: string;
          views?: number;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_portal_links_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_portal_links_replaced_by_fkey";
            columns: ["replaced_by"];
            isOneToOne: false;
            referencedRelation: "supplier_portal_links";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_services: {
        Row: {
          countries: string[];
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          kind: string;
          notes: string;
          party_id: string;
          route_from: string;
          route_to: string;
          schedules: NonNullable<Json>;
          stops: NonNullable<Json>;
          title: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          countries?: string[];
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          kind: string;
          notes?: string;
          party_id: string;
          route_from?: string;
          route_to?: string;
          schedules?: NonNullable<Json>;
          stops?: NonNullable<Json>;
          title?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          countries?: string[];
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          kind?: string;
          notes?: string;
          party_id?: string;
          route_from?: string;
          route_to?: string;
          schedules?: NonNullable<Json>;
          stops?: NonNullable<Json>;
          title?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_services_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      transfer_rates: {
        Row: {
          created_at: string;
          created_by: string | null;
          currency: string;
          customer_party_id: string | null;
          id: string;
          kind: string;
          notes: string;
          price_per_seat: number;
          route_from: string;
          route_key: string | null;
          route_to: string;
          status: string;
          supplier_party_id: string | null;
          updated_at: string;
          updated_by: string | null;
          valid_from: string;
          valid_to: string;
          vehicle_type_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          customer_party_id?: string | null;
          id?: string;
          kind: string;
          notes?: string;
          price_per_seat: number;
          route_from: string;
          route_key?: never;
          route_to: string;
          status?: string;
          supplier_party_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          valid_from: string;
          valid_to: string;
          vehicle_type_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          customer_party_id?: string | null;
          id?: string;
          kind?: string;
          notes?: string;
          price_per_seat?: number;
          route_from?: string;
          route_key?: never;
          route_to?: string;
          status?: string;
          supplier_party_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          valid_from?: string;
          valid_to?: string;
          vehicle_type_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "transfer_rates_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_rates_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "transfer_rates_customer_party_id_fkey";
            columns: ["customer_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_rates_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_rates_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_rates_vehicle_type_id_fkey";
            columns: ["vehicle_type_id"];
            isOneToOne: false;
            referencedRelation: "vehicle_types";
            referencedColumns: ["id"];
          },
        ];
      };
      transfer_request_batches: {
        Row: {
          created_at: string;
          currency: string;
          id: string;
          party_id: string;
          ref: string;
          requested_by: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          currency: string;
          id?: string;
          party_id: string;
          ref: string;
          requested_by: string;
        };
        Update: {
          created_at?: string;
          currency?: string;
          id?: string;
          party_id?: string;
          ref?: string;
          requested_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transfer_request_batches_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_request_batches_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      transfer_requests: {
        Row: {
          amount: number;
          approved_account_id: string | null;
          batch_id: string | null;
          category: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string;
          department: string;
          description: string;
          document_id: string | null;
          executed_at: string | null;
          executed_by: string | null;
          id: string;
          party_id: string | null;
          pay_by: string | null;
          payee_account: string;
          payee_bank: string;
          payee_name: string;
          payout_account_id: string | null;
          purpose: string;
          receipt_path: string;
          ref: string;
          refund_document_id: string | null;
          refunded_at: string | null;
          refunded_by: string | null;
          requested_by: string | null;
          reservation_id: string | null;
          source_account_id: string | null;
          source_kind: string;
          status: string;
          updated_at: string;
          updated_by: string | null;
          wht_amount: number;
          wht_document_id: string | null;
          wht_rate: number | null;
          wht_vat_inclusive: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          approved_account_id?: string | null;
          batch_id?: string | null;
          category?: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          department?: string;
          description: string;
          document_id?: string | null;
          executed_at?: string | null;
          executed_by?: string | null;
          id?: string;
          party_id?: string | null;
          pay_by?: string | null;
          payee_account?: string;
          payee_bank?: string;
          payee_name?: string;
          payout_account_id?: string | null;
          purpose: string;
          receipt_path?: string;
          ref: string;
          refund_document_id?: string | null;
          refunded_at?: string | null;
          refunded_by?: string | null;
          requested_by?: string | null;
          reservation_id?: string | null;
          source_account_id?: string | null;
          source_kind: string;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          wht_amount?: number;
          wht_document_id?: string | null;
          wht_rate?: number | null;
          wht_vat_inclusive?: boolean | null;
        };
        Update: {
          amount?: number;
          approved_account_id?: string | null;
          batch_id?: string | null;
          category?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          department?: string;
          description?: string;
          document_id?: string | null;
          executed_at?: string | null;
          executed_by?: string | null;
          id?: string;
          party_id?: string | null;
          pay_by?: string | null;
          payee_account?: string;
          payee_bank?: string;
          payee_name?: string;
          payout_account_id?: string | null;
          purpose?: string;
          receipt_path?: string;
          ref?: string;
          refund_document_id?: string | null;
          refunded_at?: string | null;
          refunded_by?: string | null;
          requested_by?: string | null;
          reservation_id?: string | null;
          source_account_id?: string | null;
          source_kind?: string;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          wht_amount?: number;
          wht_document_id?: string | null;
          wht_rate?: number | null;
          wht_vat_inclusive?: boolean | null;
        };
        Relationships: [
          {
            foreignKeyName: "transfer_requests_approved_account_id_fkey";
            columns: ["approved_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_batch_id_fkey";
            columns: ["batch_id"];
            isOneToOne: false;
            referencedRelation: "transfer_request_batches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_currency_fkey";
            columns: ["currency"];
            isOneToOne: false;
            referencedRelation: "currencies";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "transfer_requests_decided_by_fkey";
            columns: ["decided_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: true;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_executed_by_fkey";
            columns: ["executed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_payout_account_id_fkey";
            columns: ["payout_account_id"];
            isOneToOne: false;
            referencedRelation: "party_payout_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_refund_document_id_fkey";
            columns: ["refund_document_id"];
            isOneToOne: true;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_refunded_by_fkey";
            columns: ["refunded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_source_account_id_fkey";
            columns: ["source_account_id"];
            isOneToOne: false;
            referencedRelation: "cash_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transfer_requests_wht_document_id_fkey";
            columns: ["wht_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      user_presence: {
        Row: {
          last_seen: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          last_seen?: string;
          user_id: string;
        };
        Update: {
          last_seen?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_presence_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      vehicle_types: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          name_ar: string;
          name_key: string | null;
          seats: number;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          name_ar: string;
          name_key?: never;
          seats: number;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          name_ar?: string;
          name_key?: never;
          seats?: number;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "vehicle_types_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "vehicle_types_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      voucher_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event: string;
          id: string;
          note: string;
          voucher_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event: string;
          id?: string;
          note?: string;
          voucher_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event?: string;
          id?: string;
          note?: string;
          voucher_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "voucher_events_voucher_id_fkey";
            columns: ["voucher_id"];
            isOneToOne: false;
            referencedRelation: "vouchers";
            referencedColumns: ["id"];
          },
        ];
      };
      voucher_settings: {
        Row: {
          default_lang: string;
          emergency_phone: string;
          id: boolean;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          default_lang?: string;
          emergency_phone?: string;
          id?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          default_lang?: string;
          emergency_phone?: string;
          id?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      voucher_terms: {
        Row: {
          kind: string;
          lang: string;
          terms: NonNullable<Json>;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          kind: string;
          lang: string;
          terms?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          kind?: string;
          lang?: string;
          terms?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      vouchers: {
        Row: {
          auto: boolean;
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          data: NonNullable<Json>;
          data_hash: string;
          extras: NonNullable<Json>;
          group_id: string | null;
          id: string;
          is_current: boolean;
          issued_at: string;
          issued_by: string | null;
          kind: string;
          lang: string;
          number: string;
          replaced_by: string | null;
          reservation_id: string | null;
          status: string;
          terms: NonNullable<Json>;
          token: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          auto?: boolean;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          data: NonNullable<Json>;
          data_hash: string;
          extras?: NonNullable<Json>;
          group_id?: string | null;
          id?: string;
          is_current?: boolean;
          issued_at?: string;
          issued_by?: string | null;
          kind: string;
          lang?: string;
          number: string;
          replaced_by?: string | null;
          reservation_id?: string | null;
          status: string;
          terms?: NonNullable<Json>;
          token: string;
          version?: number;
        };
        Update: {
          auto?: boolean;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          data?: NonNullable<Json>;
          data_hash?: string;
          extras?: NonNullable<Json>;
          group_id?: string | null;
          id?: string;
          is_current?: boolean;
          issued_at?: string;
          issued_by?: string | null;
          kind?: string;
          lang?: string;
          number?: string;
          replaced_by?: string | null;
          reservation_id?: string | null;
          status?: string;
          terms?: NonNullable<Json>;
          token?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "vouchers_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "booking_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "vouchers_replaced_by_fkey";
            columns: ["replaced_by"];
            isOneToOne: false;
            referencedRelation: "vouchers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "vouchers_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      web_booking_requests: {
        Row: {
          accommodation_id: string | null;
          assigned_at: string | null;
          assigned_to: string | null;
          client_key: string;
          company_name: string;
          contact_name: string;
          converted_at: string | null;
          converted_by: string | null;
          created_at: string;
          details: NonNullable<Json>;
          email: string;
          id: string;
          item_title: string;
          kind: string;
          lang: string;
          offer_id: string | null;
          party_id: string | null;
          phone: string;
          phone_key: string;
          quoted: NonNullable<Json>;
          ref: string;
          reject_reason: string | null;
          reservation_id: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id?: string | null;
          assigned_at?: string | null;
          assigned_to?: string | null;
          client_key?: string;
          company_name: string;
          contact_name: string;
          converted_at?: string | null;
          converted_by?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          email?: string;
          id?: string;
          item_title?: string;
          kind: string;
          lang?: string;
          offer_id?: string | null;
          party_id?: string | null;
          phone: string;
          phone_key: string;
          quoted?: NonNullable<Json>;
          ref: string;
          reject_reason?: string | null;
          reservation_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          accommodation_id?: string | null;
          assigned_at?: string | null;
          assigned_to?: string | null;
          client_key?: string;
          company_name?: string;
          contact_name?: string;
          converted_at?: string | null;
          converted_by?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          email?: string;
          id?: string;
          item_title?: string;
          kind?: string;
          lang?: string;
          offer_id?: string | null;
          party_id?: string | null;
          phone?: string;
          phone_key?: string;
          quoted?: NonNullable<Json>;
          ref?: string;
          reject_reason?: string | null;
          reservation_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "web_booking_requests_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_booking_requests_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: false;
            referencedRelation: "service_offers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_booking_requests_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_booking_requests_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_admins: {
        Row: {
          created_at: string;
          created_by: string | null;
          email: string;
          full_name: string;
          is_active: boolean;
          role: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          email?: string;
          full_name?: string;
          is_active?: boolean;
          role?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          email?: string;
          full_name?: string;
          is_active?: boolean;
          role?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      web_c_article_categories: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          is_active: boolean;
          name: string;
          slug: string;
          sort_no: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          slug: string;
          sort_no?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          slug?: string;
          sort_no?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      web_c_articles: {
        Row: {
          author_name: string;
          category_id: string | null;
          content: string;
          cover_image: string;
          created_at: string;
          created_by: string | null;
          excerpt: string;
          featured: boolean;
          id: string;
          published_at: string | null;
          read_minutes: number | null;
          seo_description: string;
          seo_title: string;
          slug: string;
          status: string;
          tags: NonNullable<Json>;
          title: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          author_name?: string;
          category_id?: string | null;
          content?: string;
          cover_image?: string;
          created_at?: string;
          created_by?: string | null;
          excerpt?: string;
          featured?: boolean;
          id?: string;
          published_at?: string | null;
          read_minutes?: number | null;
          seo_description?: string;
          seo_title?: string;
          slug: string;
          status?: string;
          tags?: NonNullable<Json>;
          title?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          author_name?: string;
          category_id?: string | null;
          content?: string;
          cover_image?: string;
          created_at?: string;
          created_by?: string | null;
          excerpt?: string;
          featured?: boolean;
          id?: string;
          published_at?: string | null;
          read_minutes?: number | null;
          seo_description?: string;
          seo_title?: string;
          slug?: string;
          status?: string;
          tags?: NonNullable<Json>;
          title?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_c_articles_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "web_c_article_categories";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_content: {
        Row: {
          description: string;
          features: NonNullable<Json>;
          listing_id: string;
          photos: NonNullable<Json>;
          title: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          description?: string;
          features?: NonNullable<Json>;
          listing_id: string;
          photos?: NonNullable<Json>;
          title?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          description?: string;
          features?: NonNullable<Json>;
          listing_id?: string;
          photos?: NonNullable<Json>;
          title?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_c_content_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: true;
            referencedRelation: "web_c_listings";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_customers: {
        Row: {
          created_at: string;
          email: string;
          full_name: string;
          id: string;
          nationality: string | null;
          party_id: string | null;
          phone: string | null;
          phone_key: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email?: string;
          full_name?: string;
          id: string;
          nationality?: string | null;
          party_id?: string | null;
          phone?: string | null;
          phone_key?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          email?: string;
          full_name?: string;
          id?: string;
          nationality?: string | null;
          party_id?: string | null;
          phone?: string | null;
          phone_key?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "web_c_customers_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_listing_events: {
        Row: {
          actor: string | null;
          created_at: string;
          details: NonNullable<Json>;
          event: string;
          id: number;
          listing_id: string;
          note: string;
        };
        ComputedFields: never;
        Insert: {
          actor?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          event: string;
          id?: never;
          listing_id: string;
          note?: string;
        };
        Update: {
          actor?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          event?: string;
          id?: never;
          listing_id?: string;
          note?: string;
        };
        Relationships: [
          {
            foreignKeyName: "web_c_listing_events_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "web_c_listings";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_listings: {
        Row: {
          accommodation_id: string | null;
          created_at: string;
          created_by: string | null;
          featured: boolean;
          id: string;
          kind: string;
          offer_id: string | null;
          published: boolean;
          published_at: string | null;
          published_by: string | null;
          review_note: string;
          review_status: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          service_id: string | null;
          slug: string;
          sort_no: number;
          submitted_at: string | null;
          submitted_by: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          featured?: boolean;
          id?: string;
          kind: string;
          offer_id?: string | null;
          published?: boolean;
          published_at?: string | null;
          published_by?: string | null;
          review_note?: string;
          review_status?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          service_id?: string | null;
          slug: string;
          sort_no?: number;
          submitted_at?: string | null;
          submitted_by?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          featured?: boolean;
          id?: string;
          kind?: string;
          offer_id?: string | null;
          published?: boolean;
          published_at?: string | null;
          published_by?: string | null;
          review_note?: string;
          review_status?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          service_id?: string | null;
          slug?: string;
          sort_no?: number;
          submitted_at?: string | null;
          submitted_by?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_c_listings_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_c_listings_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: false;
            referencedRelation: "service_offers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_c_listings_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: true;
            referencedRelation: "web_c_services";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_offer_prices: {
        Row: {
          created_at: string;
          created_by: string | null;
          from_price: number | null;
          offer_id: string;
          prices: NonNullable<Json>;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          from_price?: number | null;
          offer_id: string;
          prices?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          from_price?: number | null;
          offer_id?: string;
          prices?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_c_offer_prices_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: true;
            referencedRelation: "service_offers";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_rate_rooms: {
        Row: {
          created_at: string;
          created_by: string | null;
          rate_id: string;
          room_type_id: string;
          updated_at: string;
          updated_by: string | null;
          weekday_price: number | null;
          weekend_price: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          rate_id: string;
          room_type_id: string;
          updated_at?: string;
          updated_by?: string | null;
          weekday_price?: number | null;
          weekend_price?: number | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          rate_id?: string;
          room_type_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          weekday_price?: number | null;
          weekend_price?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_c_rate_rooms_rate_id_fkey";
            columns: ["rate_id"];
            isOneToOne: false;
            referencedRelation: "stay_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_c_rate_rooms_room_type_id_fkey";
            columns: ["room_type_id"];
            isOneToOne: false;
            referencedRelation: "room_types";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_request_events: {
        Row: {
          actor: string | null;
          created_at: string;
          event: string;
          id: number;
          note: string;
          request_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor?: string | null;
          created_at?: string;
          event: string;
          id?: never;
          note?: string;
          request_id: string;
        };
        Update: {
          actor?: string | null;
          created_at?: string;
          event?: string;
          id?: never;
          note?: string;
          request_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "web_c_request_events_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "web_c_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_requests: {
        Row: {
          accommodation_id: string | null;
          assigned_at: string | null;
          assigned_to: string | null;
          cancel_reason: string | null;
          cancel_requested_at: string | null;
          client_key: string;
          contact_name: string;
          converted_at: string | null;
          converted_by: string | null;
          cost_currency: string | null;
          cost_total: number | null;
          created_at: string;
          customer_id: string | null;
          details: NonNullable<Json>;
          email: string;
          id: string;
          item_title: string;
          kind: string;
          lang: string;
          listing_id: string | null;
          offer_id: string | null;
          party_id: string | null;
          phone: string;
          phone_key: string;
          quoted: NonNullable<Json>;
          ref: string;
          reject_reason: string | null;
          reservation_id: string | null;
          service_id: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id?: string | null;
          assigned_at?: string | null;
          assigned_to?: string | null;
          cancel_reason?: string | null;
          cancel_requested_at?: string | null;
          client_key?: string;
          contact_name: string;
          converted_at?: string | null;
          converted_by?: string | null;
          cost_currency?: string | null;
          cost_total?: number | null;
          created_at?: string;
          customer_id?: string | null;
          details?: NonNullable<Json>;
          email?: string;
          id?: string;
          item_title?: string;
          kind: string;
          lang?: string;
          listing_id?: string | null;
          offer_id?: string | null;
          party_id?: string | null;
          phone: string;
          phone_key: string;
          quoted?: NonNullable<Json>;
          ref: string;
          reject_reason?: string | null;
          reservation_id?: string | null;
          service_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          accommodation_id?: string | null;
          assigned_at?: string | null;
          assigned_to?: string | null;
          cancel_reason?: string | null;
          cancel_requested_at?: string | null;
          client_key?: string;
          contact_name?: string;
          converted_at?: string | null;
          converted_by?: string | null;
          cost_currency?: string | null;
          cost_total?: number | null;
          created_at?: string;
          customer_id?: string | null;
          details?: NonNullable<Json>;
          email?: string;
          id?: string;
          item_title?: string;
          kind?: string;
          lang?: string;
          listing_id?: string | null;
          offer_id?: string | null;
          party_id?: string | null;
          phone?: string;
          phone_key?: string;
          quoted?: NonNullable<Json>;
          ref?: string;
          reject_reason?: string | null;
          reservation_id?: string | null;
          service_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "web_c_requests_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_c_requests_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "web_c_customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_c_requests_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "web_c_listings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_c_requests_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: false;
            referencedRelation: "service_offers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_c_requests_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_c_requests_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_c_requests_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "web_c_services";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_services: {
        Row: {
          cost: NonNullable<Json>;
          created_at: string;
          created_by: string | null;
          currency: string;
          details: NonNullable<Json>;
          extras: NonNullable<Json>;
          from_price: number | null;
          id: string;
          is_active: boolean;
          options: NonNullable<Json>;
          schedule: NonNullable<Json>;
          section: string;
          supplier_party_id: string;
          supplier_service_id: string | null;
          title: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          cost?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          details?: NonNullable<Json>;
          extras?: NonNullable<Json>;
          from_price?: number | null;
          id?: string;
          is_active?: boolean;
          options?: NonNullable<Json>;
          schedule?: NonNullable<Json>;
          section: string;
          supplier_party_id: string;
          supplier_service_id?: string | null;
          title: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          cost?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          details?: NonNullable<Json>;
          extras?: NonNullable<Json>;
          from_price?: number | null;
          id?: string;
          is_active?: boolean;
          options?: NonNullable<Json>;
          schedule?: NonNullable<Json>;
          section?: string;
          supplier_party_id?: string;
          supplier_service_id?: string | null;
          title?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_c_services_supplier_party_id_fkey";
            columns: ["supplier_party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_c_services_supplier_service_id_fkey";
            columns: ["supplier_service_id"];
            isOneToOne: false;
            referencedRelation: "supplier_services";
            referencedColumns: ["id"];
          },
        ];
      };
      web_c_settings: {
        Row: {
          is_public: boolean;
          key: string;
          updated_at: string;
          updated_by: string | null;
          value: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          is_public?: boolean;
          key: string;
          updated_at?: string;
          updated_by?: string | null;
          value?: NonNullable<Json>;
        };
        Update: {
          is_public?: boolean;
          key?: string;
          updated_at?: string;
          updated_by?: string | null;
          value?: NonNullable<Json>;
        };
        Relationships: [];
      };
      web_hotel_pricing: {
        Row: {
          accommodation_id: string;
          created_at: string;
          created_by: string | null;
          mode: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id: string;
          created_at?: string;
          created_by?: string | null;
          mode?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string;
          created_at?: string;
          created_by?: string | null;
          mode?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_hotel_pricing_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: true;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
        ];
      };
      web_listings: {
        Row: {
          accommodation_id: string | null;
          created_at: string;
          created_by: string | null;
          featured: boolean;
          id: string;
          kind: string;
          offer_id: string | null;
          published: boolean;
          published_at: string | null;
          published_by: string | null;
          slug: string;
          sort_no: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          featured?: boolean;
          id?: string;
          kind: string;
          offer_id?: string | null;
          published?: boolean;
          published_at?: string | null;
          published_by?: string | null;
          slug: string;
          sort_no?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          featured?: boolean;
          id?: string;
          kind?: string;
          offer_id?: string | null;
          published?: boolean;
          published_at?: string | null;
          published_by?: string | null;
          slug?: string;
          sort_no?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_listings_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_listings_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: false;
            referencedRelation: "service_offers";
            referencedColumns: ["id"];
          },
        ];
      };
      web_offer_prices: {
        Row: {
          created_at: string;
          created_by: string | null;
          from_price: number | null;
          offer_id: string;
          prices: NonNullable<Json>;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          from_price?: number | null;
          offer_id: string;
          prices?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          from_price?: number | null;
          offer_id?: string;
          prices?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_offer_prices_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: true;
            referencedRelation: "service_offers";
            referencedColumns: ["id"];
          },
        ];
      };
      web_rate_rooms: {
        Row: {
          created_at: string;
          created_by: string | null;
          rate_id: string;
          room_type_id: string;
          updated_at: string;
          updated_by: string | null;
          weekday_price: number | null;
          weekend_price: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          rate_id: string;
          room_type_id: string;
          updated_at?: string;
          updated_by?: string | null;
          weekday_price?: number | null;
          weekend_price?: number | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          rate_id?: string;
          room_type_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          weekday_price?: number | null;
          weekend_price?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_rate_rooms_rate_id_fkey";
            columns: ["rate_id"];
            isOneToOne: false;
            referencedRelation: "stay_rates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_rate_rooms_room_type_id_fkey";
            columns: ["room_type_id"];
            isOneToOne: false;
            referencedRelation: "room_types";
            referencedColumns: ["id"];
          },
        ];
      };
      web_request_events: {
        Row: {
          actor: string | null;
          created_at: string;
          event: string;
          id: number;
          note: string;
          request_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor?: string | null;
          created_at?: string;
          event: string;
          id?: never;
          note?: string;
          request_id: string;
        };
        Update: {
          actor?: string | null;
          created_at?: string;
          event?: string;
          id?: never;
          note?: string;
          request_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "web_request_events_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "web_booking_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      web_site_rooms: {
        Row: {
          accommodation_id: string;
          active: boolean;
          created_at: string;
          created_by: string | null;
          description: string;
          id: string;
          max_children: number;
          name_ar: string;
          occupancy: number;
          photos: NonNullable<Json>;
          sort_no: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id: string;
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          id?: string;
          max_children?: number;
          name_ar: string;
          occupancy?: number;
          photos?: NonNullable<Json>;
          sort_no?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accommodation_id?: string;
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          id?: string;
          max_children?: number;
          name_ar?: string;
          occupancy?: number;
          photos?: NonNullable<Json>;
          sort_no?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_site_rooms_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
        ];
      };
      web_site_season_rooms: {
        Row: {
          cost: number | null;
          created_at: string;
          created_by: string | null;
          room_id: string;
          season_id: string;
          updated_at: string;
          updated_by: string | null;
          weekday_price: number | null;
          weekend_price: number | null;
        };
        ComputedFields: never;
        Insert: {
          cost?: number | null;
          created_at?: string;
          created_by?: string | null;
          room_id: string;
          season_id: string;
          updated_at?: string;
          updated_by?: string | null;
          weekday_price?: number | null;
          weekend_price?: number | null;
        };
        Update: {
          cost?: number | null;
          created_at?: string;
          created_by?: string | null;
          room_id?: string;
          season_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          weekday_price?: number | null;
          weekend_price?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "web_site_season_rooms_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "web_site_rooms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "web_site_season_rooms_season_id_fkey";
            columns: ["season_id"];
            isOneToOne: false;
            referencedRelation: "web_site_seasons";
            referencedColumns: ["id"];
          },
        ];
      };
      web_site_seasons: {
        Row: {
          accommodation_id: string;
          active: boolean;
          created_at: string;
          created_by: string | null;
          currency: string;
          id: string;
          label: string;
          meal_plan: string;
          updated_at: string;
          updated_by: string | null;
          valid_from: string;
          valid_to: string;
        };
        ComputedFields: never;
        Insert: {
          accommodation_id: string;
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          label?: string;
          meal_plan?: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_from: string;
          valid_to: string;
        };
        Update: {
          accommodation_id?: string;
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          label?: string;
          meal_plan?: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_from?: string;
          valid_to?: string;
        };
        Relationships: [
          {
            foreignKeyName: "web_site_seasons_accommodation_id_fkey";
            columns: ["accommodation_id"];
            isOneToOne: false;
            referencedRelation: "accommodations";
            referencedColumns: ["id"];
          },
        ];
      };
      wht_entries: {
        Row: {
          amount: number;
          base: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          doc_date: string;
          document_id: string;
          gross: number;
          id: string;
          notice_id: string | null;
          pair_document_id: string;
          party_id: string;
          rate: number;
          request_id: string | null;
          reservation_id: string | null;
          service_date: string | null;
          source: string;
          vat_inclusive: boolean;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          base: number;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          doc_date: string;
          document_id: string;
          gross: number;
          id?: string;
          notice_id?: string | null;
          pair_document_id: string;
          party_id: string;
          rate: number;
          request_id?: string | null;
          reservation_id?: string | null;
          service_date?: string | null;
          source: string;
          vat_inclusive: boolean;
        };
        Update: {
          amount?: number;
          base?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          doc_date?: string;
          document_id?: string;
          gross?: number;
          id?: string;
          notice_id?: string | null;
          pair_document_id?: string;
          party_id?: string;
          rate?: number;
          request_id?: string | null;
          reservation_id?: string | null;
          service_date?: string | null;
          source?: string;
          vat_inclusive?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "wht_entries_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "wht_entries_notice_id_fkey";
            columns: ["notice_id"];
            isOneToOne: false;
            referencedRelation: "wht_notices";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "wht_entries_pair_document_id_fkey";
            columns: ["pair_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "wht_entries_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "wht_entries_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "transfer_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "wht_entries_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      wht_notices: {
        Row: {
          amount: number;
          base: number;
          currency: string;
          date_from: string | null;
          date_to: string | null;
          gross: number;
          id: string;
          issued_at: string;
          issued_by: string | null;
          no: string;
          party_id: string;
          rate: number | null;
          reservation_id: string | null;
          scope: string;
          seq: number;
          status: string;
          supplier_name: string;
          supplier_tax_id: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          base: number;
          currency: string;
          date_from?: string | null;
          date_to?: string | null;
          gross: number;
          id?: string;
          issued_at?: string;
          issued_by?: string | null;
          no: string;
          party_id: string;
          rate?: number | null;
          reservation_id?: string | null;
          scope: string;
          seq: number;
          status?: string;
          supplier_name: string;
          supplier_tax_id?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          year: number;
        };
        Update: {
          amount?: number;
          base?: number;
          currency?: string;
          date_from?: string | null;
          date_to?: string | null;
          gross?: number;
          id?: string;
          issued_at?: string;
          issued_by?: string | null;
          no?: string;
          party_id?: string;
          rate?: number | null;
          reservation_id?: string | null;
          scope?: string;
          seq?: number;
          status?: string;
          supplier_name?: string;
          supplier_tax_id?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "wht_notices_party_id_fkey";
            columns: ["party_id"];
            isOneToOne: false;
            referencedRelation: "parties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "wht_notices_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      wht_offsets: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string | null;
          doc_date: string;
          document_id: string;
          id: string;
          idempotency_key: string;
          notes: string;
          pair_document_id: string;
          period: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by?: string | null;
          doc_date: string;
          document_id: string;
          id?: string;
          idempotency_key: string;
          notes?: string;
          pair_document_id: string;
          period: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string | null;
          doc_date?: string;
          document_id?: string;
          id?: string;
          idempotency_key?: string;
          notes?: string;
          pair_document_id?: string;
          period?: string;
        };
        Relationships: [
          {
            foreignKeyName: "wht_offsets_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "wht_offsets_pair_document_id_fkey";
            columns: ["pair_document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      wht_remittances: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string | null;
          doc_date: string;
          document_id: string;
          id: string;
          idempotency_key: string;
          notes: string;
          quarter: number;
          transfer_ref: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by?: string | null;
          doc_date: string;
          document_id: string;
          id?: string;
          idempotency_key: string;
          notes?: string;
          quarter: number;
          transfer_ref?: string;
          year: number;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string | null;
          doc_date?: string;
          document_id?: string;
          id?: string;
          idempotency_key?: string;
          notes?: string;
          quarter?: number;
          transfer_ref?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "wht_remittances_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "fin_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      wht_removed: {
        Row: {
          entry: NonNullable<Json>;
          id: string;
          reason: string;
          removed_at: string;
          removed_by: string | null;
          reservation_id: string;
          side: string;
        };
        ComputedFields: never;
        Insert: {
          entry: NonNullable<Json>;
          id?: string;
          reason: string;
          removed_at?: string;
          removed_by?: string | null;
          reservation_id: string;
          side: string;
        };
        Update: {
          entry?: NonNullable<Json>;
          id?: string;
          reason?: string;
          removed_at?: string;
          removed_by?: string | null;
          reservation_id?: string;
          side?: string;
        };
        Relationships: [
          {
            foreignKeyName: "wht_removed_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      zz_wipe_backup: {
        Row: {
          at: string | null;
          data: Json | null;
          id: number;
          tbl: string | null;
        };
        ComputedFields: never;
        Insert: {
          at?: string | null;
          data?: Json | null;
          id?: number;
          tbl?: string | null;
        };
        Update: {
          at?: string | null;
          data?: Json | null;
          id?: number;
          tbl?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      audit_feed: {
        Row: {
          action: string | null;
          actor_id: string | null;
          created_at: string | null;
          details: Json | null;
          entity: string | null;
          entity_id: string | null;
          id: number | null;
        };
        ComputedFields: never;
        Insert: {
          action?: string | null;
          actor_id?: string | null;
          created_at?: string | null;
          details?: never;
          entity?: string | null;
          entity_id?: string | null;
          id?: number | null;
        };
        Update: {
          action?: string | null;
          actor_id?: string | null;
          created_at?: string | null;
          details?: never;
          entity?: string | null;
          entity_id?: string | null;
          id?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      bank_account_balances: {
        Row: {
          account_last4: string | null;
          account_name: string | null;
          bank_name: string | null;
          book_balance: number | null;
          code: string | null;
          created_at: string | null;
          currency: string | null;
          gl_account_id: string | null;
          id: string | null;
          is_active: boolean | null;
          opening_balance: number | null;
          opening_date: string | null;
          statement_balance: number | null;
          statement_date: string | null;
          unreconciled_count: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "bank_accounts_gl_account_id_fkey";
            columns: ["gl_account_id"];
            isOneToOne: false;
            referencedRelation: "gl_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      client_balances: {
        Row: {
          balance: number | null;
          client_id: string | null;
          prepaid_available: number | null;
          receivable: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      hotel_balances: {
        Row: {
          hotel_id: string | null;
          payable: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      reservation_line_totals: {
        Row: {
          cost_total: number | null;
          currency: string | null;
          line_id: string | null;
          line_kind: string | null;
          reservation_id: string | null;
          sell_total: number | null;
          status: string | null;
          supplier_party_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
    };
    Functions: {
      _audit: {
        Args: { _action: string; _details?: Json; _entity: string; _id: string };
        Returns: undefined;
      };
      _event: {
        Args: {
          _action: string;
          _booking: string;
          _comment?: string;
          _details?: Json;
        };
        Returns: undefined;
      };
      _notify: {
        Args: {
          _body: string;
          _dedupe?: string;
          _kind: string;
          _link: string;
          _title: string;
          _user: string;
        };
        Returns: undefined;
      };
      _notify_roles: {
        Args: {
          _body: string;
          _dedupe?: string;
          _kind: string;
          _link: string;
          _roles: Database["public"]["Enums"]["app_role"][];
          _title: string;
        };
        Returns: undefined;
      };
      _refresh_payment_status: {
        Args: { _booking: string };
        Returns: undefined;
      };
      _reminders_for: { Args: { _booking: string }; Returns: number };
      _require: {
        Args: { _roles: Database["public"]["Enums"]["app_role"][] };
        Returns: undefined;
      };
      _today: { Args: Record<PropertyKey, never>; Returns: string };
      _units: {
        Args: {
          _adults: number;
          _children: number;
          _nights: number;
          _rooms: number;
          _unit: Database["public"]["Enums"]["pricing_unit"];
        };
        Returns: number;
      };
      access_can: { Args: { _permission: string }; Returns: boolean };
      access_can_approve: {
        Args: { _amount: number; _currency: string; _permission: string };
        Returns: boolean;
      };
      access_log_admin: {
        Args: { _action: string; _user: string };
        Returns: undefined;
      };
      access_my_pages: { Args: Record<PropertyKey, never>; Returns: Json };
      access_pages_admin: { Args: Record<PropertyKey, never>; Returns: Json };
      access_role_pages_set: {
        Args: { _pages: string[]; _role: string };
        Returns: Json;
      };
      access_set_active: {
        Args: { _active: boolean; _user: string };
        Returns: undefined;
      };
      access_set_roles: {
        Args: { _roles: string[]; _user: string };
        Returns: undefined;
      };
      access_user_page_set: {
        Args: { _mode: string; _page: string; _user: string };
        Returns: Json;
      };
      approve_credit_override: {
        Args: { _id: string; _note: string };
        Returns: undefined;
      };
      approve_rate: { Args: { _id: string }; Returns: undefined };
      archive_rate: { Args: { _id: string }; Returns: undefined };
      arrival_collect: {
        Args: {
          _amount: number;
          _key: string;
          _note?: string;
          _receiver: string;
          _reservation: string;
        };
        Returns: Json;
      };
      arrivals_board: {
        Args: { _account?: string; _q?: string };
        Returns: Json;
      };
      bank_auto_match: { Args: { _account: string }; Returns: number };
      bank_candidates: { Args: { _line: string }; Returns: Json };
      bank_import: {
        Args: { _account: string; _file: string; _rows: Json };
        Returns: Json;
      };
      bank_reconciliation: { Args: { _account: string }; Returns: Json };
      bank_record_expense: {
        Args: {
          _cost_center?: string;
          _expense?: string;
          _line: string;
          _note?: string;
        };
        Returns: Json;
      };
      bank_set: {
        Args: {
          _action: string;
          _line: string;
          _movement?: string;
          _note?: string;
        };
        Returns: undefined;
      };
      bank_transfer: { Args: { p: Json }; Returns: string };
      booking_board: {
        Args: { _kind?: string; _q?: string };
        Returns: {
          checked_in_at: string;
          confirmation_no: string;
          cover_path: string;
          created_at: string;
          created_by_name: string;
          credit_approved: boolean;
          credit_hold: string;
          currency: string;
          customer_id: string;
          customer_mode: string;
          customer_name: string;
          customer_phone: string;
          due: number;
          end_date: string;
          kind: string;
          meal_plan: string;
          names_complete: boolean;
          nights: number;
          outstanding: number;
          paid: number;
          pending_transfers: number;
          ref: string;
          refunded_at: string;
          rejected_transfers: number;
          reservation_id: string;
          rooms: Json;
          rooms_count: number;
          section: string;
          service_kind: string;
          stage: string;
          start_date: string;
          subtitle: string;
          title: string;
        }[];
      };
      booking_cancellation: { Args: { _reservation: string }; Returns: Json };
      booking_collection_options: {
        Args: { _lines?: Json; _reservation?: string };
        Returns: Json;
      };
      booking_collection_schedule_save: {
        Args: {
          _box?: string;
          _items: Json;
          _key: string;
          _note?: string;
          _reservation: string;
          _version?: string;
        };
        Returns: Json;
      };
      booking_collection_schedule_set: {
        Args: {
          _box?: string;
          _items: Json;
          _note?: string;
          _reservation: string;
        };
        Returns: Json;
      };
      booking_credit_check: {
        Args: { _id: string };
        Returns: {
          client_balance: number;
          credit_after: number;
          credit_in_use: number;
          credit_limit: number;
          credit_ok: boolean;
          prepaid_available: number;
          prepaid_ok: boolean;
        }[];
      };
      booking_cust_wht: { Args: { _reservation: string }; Returns: Json };
      booking_cust_wht_apply: {
        Args: {
          _key: string;
          _rate?: number;
          _reservation: string;
          _vat?: boolean;
        };
        Returns: Json;
      };
      booking_customer_add: {
        Args: { _kind: string; _name: string; _phone: string };
        Returns: Json;
      };
      booking_customer_brief: { Args: { _ids: string[] }; Returns: Json };
      booking_customer_find: {
        Args: { _kind: string; _q: string };
        Returns: Json;
      };
      booking_deposit_status: { Args: { _ids: string[] }; Returns: Json };
      booking_doc_add: {
        Args: { _p: Json; _reservation: string };
        Returns: string;
      };
      booking_doc_remove: { Args: { _doc: string }; Returns: undefined };
      booking_docs: { Args: { _reservation: string }; Returns: Json };
      booking_fx_cover: {
        Args: {
          _from: string;
          _need: number;
          _note: string;
          _reservation: string;
        };
        Returns: Json;
      };
      booking_fx_quote: {
        Args: { _from: string; _reservation: string };
        Returns: Json;
      };
      booking_group_ids: {
        Args: { _ids: string[] };
        Returns: {
          group_id: string;
          reservation_id: string;
        }[];
      };
      booking_group_pay: {
        Args: { _key: string; _payment: Json; _reservation: string };
        Returns: Json;
      };
      booking_installments: { Args: { _reservation: string }; Returns: Json };
      booking_manifest: {
        Args: { _from?: string; _to?: string };
        Returns: Json;
      };
      booking_money: {
        Args: { _booking: string };
        Returns: {
          collected: number;
          credit_covered: number;
          due_now: number;
          outstanding: number;
          pending_paid: number;
          prepaid_applied: number;
          total_sell: number;
          verified_paid: number;
        }[];
      };
      booking_no_show: {
        Args: { _note?: string; _on?: boolean; _reservation: string };
        Returns: undefined;
      };
      booking_overpaid_decide: {
        Args: { _id: string; _note?: string; _refund?: Json; _way: string };
        Returns: Json;
      };
      booking_overpaid_list: { Args: { _status?: string }; Returns: Json };
      booking_payment_plan_set: {
        Args: { _arrival: number; _hotel: number; _reservation: string };
        Returns: Json;
      };
      booking_payment_plan_set_box: {
        Args: {
          _arrival: number;
          _box?: string;
          _hotel: number;
          _reservation: string;
        };
        Returns: Json;
      };
      booking_people: { Args: { _reservation: string }; Returns: Json };
      booking_people_set: {
        Args: {
          _note: string;
          _reservation: string;
          _sold_by: string;
          _sourced_by: string;
        };
        Returns: Json;
      };
      booking_plan_debt_set: {
        Args: { _amount: number; _reservation: string };
        Returns: Json;
      };
      booking_plan_extra_set: {
        Args: { _amount: number; _reservation: string; _way: string };
        Returns: Json;
      };
      booking_plan_debts: {
        Args: { _ids: string[] };
        Returns: {
          debt: number;
          reservation_id: string;
        }[];
      };
      booking_plan_extras: {
        Args: { _ids: string[] };
        Returns: {
          extra: number;
          reservation_id: string;
          way: string;
        }[];
      };
      booking_profit: {
        Args: { _from?: string; _to?: string };
        Returns: {
          cost: number;
          created_by_name: string;
          currency: string;
          customer_id: string;
          customer_name: string;
          end_date: string;
          is_demo: boolean;
          kinds: string[];
          missing_cost: number;
          paid: number;
          ref: string;
          reservation_id: string;
          sell: number;
          start_date: string;
          status: string;
          supplier_paid: number;
        }[];
      };
      booking_set_customer_due: {
        Args: { _date: string; _reservation: string; _way: string };
        Returns: undefined;
      };
      booking_set_customer_installments: {
        Args: { _items: Json; _note?: string; _reservation: string };
        Returns: Json;
      };
      booking_set_supplier_due: {
        Args: { _date: string; _reason?: string; _reservation: string };
        Returns: undefined;
      };
      booking_sheet_extra: {
        Args: { _ids: string[] };
        Returns: {
          adults: number;
          children: number;
          customer_due_date: string;
          customer_pay_way: string;
          lead_guest: string;
          notes: string;
          owner_name: string;
          reservation_id: string;
          source: string;
        }[];
      };
      booking_staff: {
        Args: Record<PropertyKey, never>;
        Returns: {
          full_name: string;
          id: string;
          job: string;
        }[];
      };
      booking_supplier_collect_record: {
        Args: { _amount: number; _note: string; _reservation: string };
        Returns: Json;
      };
      booking_supplier_collect_set: {
        Args: { _amount: number; _reservation: string };
        Returns: undefined;
      };
      booking_supplier_collected: {
        Args: { _amount: number; _reservation: string };
        Returns: Json;
      };
      booking_use_balance: {
        Args: { _amount: number; _reservation: string };
        Returns: Json;
      };
      booking_wht: { Args: { _reservation: string }; Returns: Json };
      booking_wht_apply: {
        Args: { _key: string; _reservation: string };
        Returns: Json;
      };
      budget_approve: {
        Args: { _note?: string; _year: number };
        Returns: undefined;
      };
      budget_get: { Args: { _year: number }; Returns: Json };
      budget_month: { Args: { _account: string; _date: string }; Returns: Json };
      budget_save: {
        Args: { _lines: Json; _notes?: string; _year: number };
        Returns: Json;
      };
      cancel_booking: {
        Args: {
          _client_penalty?: number;
          _id: string;
          _reason: string;
          _supplier_penalty?: number;
        };
        Returns: undefined;
      };
      cancellation_decide: {
        Args: {
          _customer_fee: number;
          _note?: string;
          _refund?: Json;
          _reservation: string;
          _supplier_fee: number;
          _way: string;
        };
        Returns: Json;
      };
      cancellation_payee: { Args: { _reservation: string }; Returns: Json };
      cancellation_settle: {
        Args: {
          _customer_fee: number;
          _note?: string;
          _refund?: number;
          _reservation: string;
          _source_kind?: string;
          _supplier_fee: number;
          _way: string;
        };
        Returns: Json;
      };
      cancellations_list: { Args: { _status?: string }; Returns: Json };
      cash_account_close: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      cash_account_close_check: { Args: { _id: string }; Returns: Json };
      cash_account_custodians: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_id: string;
          account_name: string;
          custodian_id: string;
          custodian_name: string;
        }[];
      };
      cash_account_reopen: { Args: { _id: string }; Returns: undefined };
      cash_account_set_custodian: {
        Args: { _account: string; _user: string };
        Returns: undefined;
      };
      cash_flow: {
        Args: { _from: string; _to: string };
        Returns: {
          cash_in: number;
          cash_out: number;
          txn_type: Database["public"]["Enums"]["bank_txn_type"];
        }[];
      };
      cash_forecast: { Args: { _days?: number }; Returns: Json };
      cash_payments: {
        Args: { _from?: string; _reservations?: string[]; _to?: string };
        Returns: Json;
      };
      cash_receipts: {
        Args: { _from?: string; _reservations?: string[]; _to?: string };
        Returns: Json;
      };
      cashbox_confirm: {
        Args: { _doc: string; _note?: string; _received: boolean };
        Returns: undefined;
      };
      chat_all_dms: { Args: Record<PropertyKey, never>; Returns: Json };
      chat_channel_add: {
        Args: { _room: string; _users: string[] };
        Returns: undefined;
      };
      chat_channel_create: {
        Args: { _members?: string[]; _name: string };
        Returns: string;
      };
      chat_channel_leave: { Args: { _room: string }; Returns: undefined };
      chat_delete: { Args: { _id: string }; Returns: undefined };
      chat_dm_open: { Args: { _user: string }; Returns: string };
      chat_follow: {
        Args: { _on: boolean; _reservation: string };
        Returns: undefined;
      };
      chat_following: { Args: { _reservation: string }; Returns: boolean };
      chat_mark_read: { Args: { _room: string }; Returns: undefined };
      chat_mentionables: { Args: { _reservation: string }; Returns: Json };
      chat_messages: { Args: { _limit?: number; _room: string }; Returns: Json };
      chat_msg_delete: { Args: { _id: string }; Returns: undefined };
      chat_people: { Args: Record<PropertyKey, never>; Returns: Json };
      chat_ping: { Args: Record<PropertyKey, never>; Returns: undefined };
      chat_post: {
        Args: {
          _body: string;
          _files?: Json;
          _mentions?: string[];
          _reservation: string;
        };
        Returns: string;
      };
      chat_rooms_list: { Args: Record<PropertyKey, never>; Returns: Json };
      chat_send: {
        Args: {
          _body: string;
          _files?: Json;
          _mentions?: string[];
          _room: string;
        };
        Returns: string;
      };
      chat_thread: { Args: { _reservation: string }; Returns: Json };
      chat_unread_total: { Args: Record<PropertyKey, never>; Returns: number };
      checkin_coverage: { Args: { _reservation: string }; Returns: Json };
      checkin_exception_decide: {
        Args: { _approve: boolean; _id: string; _note?: string };
        Returns: Json;
      };
      checkin_exception_get: { Args: { _reservation: string }; Returns: Json };
      checkin_exception_grant: {
        Args: {
          _reason: string;
          _reservation: string;
          _room_type: string;
          _unit: number;
        };
        Returns: string;
      };
      checkin_exception_request: {
        Args: {
          _collected?: number;
          _marks: Json;
          _note?: string;
          _reason: string;
          _reservation: string;
        };
        Returns: Json;
      };
      checkin_exception_revoke: {
        Args: { _id: string; _note: string };
        Returns: undefined;
      };
      checkin_exception_withdraw: { Args: { _id: string }; Returns: undefined };
      checkin_exceptions_waiting: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      checkin_marks_preview: {
        Args: { _marks: Json; _reservation: string };
        Returns: Json;
      };
      cheque_book_add: {
        Args: {
          _account: string;
          _first: string;
          _last: string;
          _note?: string;
        };
        Returns: Json;
      };
      cheque_book_close: {
        Args: { _book: string; _note: string };
        Returns: undefined;
      };
      cheque_books_list: { Args: Record<PropertyKey, never>; Returns: Json };
      cheque_bounce: {
        Args: { _date?: string; _id: string; _reason: string };
        Returns: undefined;
      };
      cheque_bounce_fee: {
        Args: { _amount: number; _id: string; _note?: string };
        Returns: Json;
      };
      cheque_cancel: {
        Args: { _id: string; _note?: string };
        Returns: undefined;
      };
      cheque_clear: { Args: { _date?: string; _id: string }; Returns: Json };
      cheque_decide_bounce: {
        Args: { _decision: string; _id: string; _note?: string };
        Returns: undefined;
      };
      cheque_decide_early: {
        Args: { _approve: boolean; _id: string; _note?: string };
        Returns: undefined;
      };
      cheque_deposit: {
        Args: { _account: string; _date?: string; _id: string };
        Returns: undefined;
      };
      cheque_events: { Args: { _id: string }; Returns: Json };
      cheque_leaf_void: {
        Args: { _book: string; _leaf: string; _reason: string };
        Returns: undefined;
      };
      cheque_request_early: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      cheque_return: {
        Args: { _id: string; _note: string };
        Returns: undefined;
      };
      cheques_confirm: {
        Args: { _batch: string; _note?: string; _ok: boolean };
        Returns: Json;
      };
      cheques_gm_queue: { Args: Record<PropertyKey, never>; Returns: Json };
      cheques_list: {
        Args: { _party?: string; _q?: string; _status?: string };
        Returns: Json;
      };
      cheques_register: {
        Args: {
          _currency: string;
          _items: Json;
          _note?: string;
          _party: string;
          _replaces?: string;
          _reservation: string;
          _rest_date?: string;
          _rest_way?: string;
        };
        Returns: Json;
      };
      cheques_summary: { Args: Record<PropertyKey, never>; Returns: Json };
      client_account_summary: {
        Args: { _client: string };
        Returns: {
          credit_available: number;
          credit_limit: number;
          payment_terms_days: number;
          prepaid_available: number;
          receivable: number;
        }[];
      };
      client_deposit: { Args: { p: Json }; Returns: string };
      collection_log: {
        Args: {
          _amount?: number;
          _currency?: string;
          _kind: string;
          _note?: string;
          _party: string;
          _promised?: string;
          _refs?: string[];
        };
        Returns: string;
      };
      collection_notes_list: { Args: { _party?: string }; Returns: Json };
      collection_request: {
        Args: { _party?: string; _reservations?: string[]; _side?: string };
        Returns: Json;
      };
      company_dashboard: {
        Args: { _demo?: boolean; _month?: string };
        Returns: Json;
      };
      company_position: { Args: { _days?: number }; Returns: Json };
      company_position_parties: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      wht_letterhead_save: { Args: { _p: Json }; Returns: Json };
      wht_supplier_tax_id_fill: { Args: { _party: string; _tax_id: string }; Returns: Json };
      company_profile_save: {
        Args: { _p: Json };
        Returns: {
          address: string;
          bank_details: NonNullable<Json>;
          brand_color: string;
          commercial_registration: string;
          created_at: string;
          created_by: string | null;
          email: string;
          id: boolean;
          invoice_notes: string;
          legal_name: string;
          logo_path: string | null;
          name: string;
          name_en: string;
          phone: string;
          receipt_notes: string;
          tagline: string;
          tax_id: string;
          tourism_license: string;
          updated_at: string;
          updated_by: string | null;
          voucher_notes: string;
          website: string;
          whatsapp: string;
          wht_notice: Json;
        };
        SetofOptions: {
          from: "*";
          to: "company_profile";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      confirm_reservation: {
        Args: {
          _confirmation_ref: string;
          _doc_path: string;
          _id: string;
          _note: string;
        };
        Returns: undefined;
      };
      cost_center_save: { Args: { p: Json }; Returns: string };
      create_price_request: { Args: { p: Json }; Returns: string };
      crm_assign: { Args: { _leads: string[]; _to: string }; Returns: number };
      crm_convert: { Args: { _lead: string; _note: string }; Returns: Json };
      crm_due: { Args: Record<PropertyKey, never>; Returns: Json };
      crm_import: {
        Args: { _owners: string[]; _rows: Json; _source: string };
        Returns: Json;
      };
      crm_lead_get: { Args: { _id: string }; Returns: Json };
      crm_lead_save: { Args: { _id: string; _p: Json }; Returns: Json };
      crm_leads_list: { Args: Record<PropertyKey, never>; Returns: Json };
      crm_log: {
        Args: {
          _hope: boolean;
          _lead: string;
          _next: string;
          _note: string;
          _outcome: string;
          _reason: string;
        };
        Returns: Json;
      };
      crm_report: { Args: { _from: string; _to: string }; Returns: Json };
      cust_wht_notice_file_set: {
        Args: { _entry: string; _path: string };
        Returns: Json;
      };
      cust_wht_notice_set: {
        Args: { _entry: string; _received: boolean };
        Returns: Json;
      };
      cust_wht_quarter: { Args: { _q: number; _year: number }; Returns: Json };
      custodies_board: { Args: Record<PropertyKey, never>; Returns: Json };
      custody_decide: {
        Args: {
          _action: string;
          _custody: string;
          _due_on?: string;
          _installment?: number;
          _note?: string;
        };
        Returns: Json;
      };
      custody_detail: { Args: { _id: string }; Returns: Json };
      custody_item_add: {
        Args: {
          _amount: number;
          _cash_account?: string;
          _category?: string;
          _custody: string;
          _date: string;
          _description?: string;
          _kind: string;
          _no_receipt_reason?: string;
          _receipt_path?: string;
        };
        Returns: Json;
      };
      custody_item_review: {
        Args: { _approve: boolean; _item: string; _note?: string };
        Returns: Json;
      };
      custody_item_withdraw: { Args: { _item: string }; Returns: undefined };
      custody_request: {
        Args: {
          _amount: number;
          _due_on?: string;
          _payee_account?: string;
          _payee_bank?: string;
          _purpose: string;
          _source_account?: string;
          _source_kind?: string;
        };
        Returns: Json;
      };
      custody_requests: { Args: { _ids: string[] }; Returns: Json };
      customer_accounts: {
        Args: { _party?: string; _q?: string };
        Returns: {
          balance: number;
          category: string;
          code: string;
          credit_limit: number;
          currency: string;
          headroom: number;
          id: string;
          is_supplier: boolean;
          name: string;
          payment_mode: string;
          pending_deposits: number;
          phone: string;
          supplier_owed: number;
          used: number;
        }[];
      };
      customer_balance: { Args: { _party: string }; Returns: Json };
      customer_balance_apply: {
        Args: {
          _amount: number;
          _currency: string;
          _party: string;
          _reservations?: string[];
        };
        Returns: Json;
      };
      customer_by_phone: { Args: { _phone: string }; Returns: Json };
      customer_create: {
        Args: { _extra: Json; _kind: string; _name: string; _phone: string };
        Returns: Json;
      };
      customer_debt_plan_end: {
        Args: { _currency: string; _party: string };
        Returns: undefined;
      };
      customer_debt_plan_set: {
        Args: {
          _currency: string;
          _items: Json;
          _note?: string;
          _party: string;
        };
        Returns: Json;
      };
      customer_debt_plans: { Args: Record<PropertyKey, never>; Returns: Json };
      customer_deposit: {
        Args: {
          _account: string;
          _amount: number;
          _doc_date?: string;
          _key: string;
          _method: string;
          _notes?: string;
          _party: string;
          _receiver?: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      customer_directory: { Args: Record<PropertyKey, never>; Returns: Json };
      customer_opening_dues: { Args: Record<PropertyKey, never>; Returns: Json };
      customer_payment_record: {
        Args: {
          _account: string;
          _amount: number;
          _doc_date: string;
          _key: string;
          _method: string;
          _notes: string;
          _party: string;
          _purpose: string;
          _receiver: string;
          _transfer_ref: string;
        };
        Returns: Json;
      };
      customer_portal_comments: { Args: { _party: string }; Returns: Json };
      customer_portal_create: {
        Args: {
          _currency: string;
          _expires_at: string;
          _from: string;
          _note?: string;
          _party: string;
          _snapshot: Json;
          _to: string;
        };
        Returns: Json;
      };
      customer_portal_links: { Args: { _party: string }; Returns: Json };
      customer_portal_replace: {
        Args: {
          _expires_at: string;
          _from: string;
          _id: string;
          _snapshot: Json;
          _to: string;
        };
        Returns: Json;
      };
      customer_portal_reply: {
        Args: { _body: string; _comment: string };
        Returns: string;
      };
      customer_portal_revoke: {
        Args: { _id: string; _reason?: string };
        Returns: undefined;
      };
      customer_portal_set_status: {
        Args: { _comment: string; _status: string };
        Returns: undefined;
      };
      customer_profile: { Args: { _party: string }; Returns: Json };
      customer_set_credit: {
        Args: { _limit?: number; _mode: string; _party: string };
        Returns: undefined;
      };
      customer_set_kind: {
        Args: { _kind: string; _party: string };
        Returns: Json;
      };
      customer_update: {
        Args: {
          _adv?: Json;
          _extra?: Json;
          _kind: string;
          _name: string;
          _party: string;
          _phone: string;
        };
        Returns: Json;
      };
      customer_wht: { Args: { _party: string }; Returns: Json };
      customer_wht_detail: { Args: { _party: string }; Returns: Json };
      customer_wht_period_preview: {
        Args: { _from: string; _party: string; _to: string };
        Returns: Json;
      };
      customer_wht_settings_save: {
        Args: { _applies: boolean; _party: string; _rate: number };
        Returns: Json;
      };
      customers_to_classify: { Args: Record<PropertyKey, never>; Returns: Json };
      daytrip_seats: { Args: { _date: string; _offer: string }; Returns: Json };
      decide_date_change: {
        Args: { _approve: boolean; _note: string; _request: string };
        Returns: undefined;
      };
      decide_expense: {
        Args: { _approve: boolean; _id: string; _reason: string };
        Returns: undefined;
      };
      decide_price_exception: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      decide_supplier_variance: {
        Args: { _accept: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      email_compose: {
        Args: {
          _hotel?: string;
          _kind: string;
          _party?: string;
          _reservation?: string;
          _side: string;
        };
        Returns: Json;
      };
      email_log: { Args: { _q?: string; _status?: string }; Returns: Json };
      email_opened: {
        Args: {
          _attachment_bytes: number;
          _attachments: string[];
          _body: string;
          _cc: string[];
          _doc_ref: string;
          _hotel: string;
          _kind: string;
          _lang: string;
          _party: string;
          _reservation: string;
          _side: string;
          _subject: string;
          _to: string[];
          _way: string;
        };
        Returns: string;
      };
      email_party_add: {
        Args: { _email: string; _name?: string; _party: string };
        Returns: undefined;
      };
      email_party_pref_set: {
        Args: { _note?: string; _off: boolean; _party: string };
        Returns: undefined;
      };
      email_send_begin: {
        Args: {
          _attachment_bytes: number;
          _attachments: string[];
          _body: string;
          _cc: string[];
          _doc_ref: string;
          _hotel: string;
          _kind: string;
          _lang: string;
          _party: string;
          _reservation: string;
          _side: string;
          _subject: string;
          _to: string[];
        };
        Returns: string;
      };
      email_send_finish: {
        Args: { _error: string; _id: string; _message_id: string; _ok: boolean };
        Returns: undefined;
      };
      email_settings_get: { Args: Record<PropertyKey, never>; Returns: Json };
      email_settings_save: { Args: { _s: Json }; Returns: undefined };
      email_supplier_state: { Args: { _reservation: string }; Returns: Json };
      expense_record: {
        Args: {
          _amount: number;
          _cash: string;
          _cost_center: string;
          _date: string;
          _expense: string;
          _key: string;
          _notes?: string;
          _payee?: string;
          _receipt_path?: string;
          _recurring?: string;
        };
        Returns: Json;
      };
      expense_report: {
        Args: { _currency?: string; _from: string; _to: string };
        Returns: {
          account_id: string;
          amount: number;
          cost_center_id: string;
          month: string;
        }[];
      };
      expenses_overview: {
        Args: { _from?: string; _to?: string };
        Returns: Json;
      };
      fin_account_movements: {
        Args: {
          _account: string;
          _from?: string;
          _limit?: number;
          _offset?: number;
          _to?: string;
        };
        Returns: {
          amount: number;
          balance: number;
          created_at: string;
          description: string;
          direction: number;
          document_id: string;
          id: string;
          kind: string;
          movement_date: string;
          party_name: string;
          ref: string;
          total_count: number;
        }[];
      };
      fin_account_transfer: {
        Args: {
          _amount: number;
          _doc_date: string;
          _from: string;
          _key: string;
          _notes?: string;
          _to: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      fin_allocate: {
        Args: {
          _amount: number;
          _doc: string;
          _note?: string;
          _reservation: string;
        };
        Returns: Json;
      };
      fin_balances_list: {
        Args: { _only_open?: boolean; _q?: string; _side: string };
        Returns: {
          charged: number;
          code: string;
          currency: string;
          name: string;
          net_balance: number;
          party_id: string;
          pending_cost_lines: number;
          remaining: number;
          settled: number;
          unallocated: number;
        }[];
      };
      fin_cancel_draft: {
        Args: { _doc: string; _reason: string };
        Returns: undefined;
      };
      fin_cash_account_summary: {
        Args: Record<PropertyKey, never>;
        Returns: {
          balance: number;
          code: string;
          currency: string;
          id: string;
          inflow: number;
          is_active: boolean;
          kind: string;
          last_movement: string;
          movements: number;
          name: string;
          outflow: number;
        }[];
      };
      fin_cash_pending: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_id: string;
          amount: number;
          currency: string;
          oldest: string;
          transfers: number;
        }[];
      };
      fin_cash_period: {
        Args: { _from?: string; _to?: string };
        Returns: {
          account_id: string;
          inflow: number;
          movements: number;
          outflow: number;
          prev_inflow: number;
          prev_movements: number;
          prev_outflow: number;
        }[];
      };
      fin_document_detail: { Args: { _doc: string }; Returns: Json };
      fin_open_items: {
        Args: {
          _currency: string;
          _party: string;
          _side: string;
          _supplier?: string;
        };
        Returns: {
          due: number;
          first_date: string;
          lead_guest: string;
          outstanding: number;
          paid: number;
          ref: string;
          reservation_id: string;
          status: string;
          supplier_due: number;
          supplier_outstanding: number;
          supplier_paid: number;
        }[];
      };
      fin_opening_balance: {
        Args: {
          _account: string;
          _amount: number;
          _doc_date: string;
          _key: string;
          _notes?: string;
        };
        Returns: Json;
      };
      fin_party_balances: { Args: { _party: string }; Returns: Json };
      partner_loan_account_create: {
        Args: { _code?: string; _name: string };
        Returns: string;
      };
      partner_loan_opening: {
        Args: {
          _account: string;
          _amount: number;
          _date: string;
          _key: string;
          _notes?: string;
        };
        Returns: Json;
      };
      partner_loans: { Args: Record<PropertyKey, never>; Returns: Json };
      fin_party_statement: {
        Args: {
          _currency: string;
          _from?: string;
          _party: string;
          _side: string;
          _to?: string;
        };
        Returns: {
          balance: number;
          charge: number;
          description: string;
          document_id: string;
          entry_date: string;
          entry_type: string;
          payment: number;
          ref: string;
          reservation_id: string;
        }[];
      };
      fin_post_supplier_payment: {
        Args: {
          _account: string;
          _counterparty?: string;
          _doc: string;
          _doc_date: string;
          _method: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      fin_reconcile: {
        Args: Record<PropertyKey, never>;
        Returns: {
          check_code: string;
          details: Json;
          problem_count: number;
          severity: string;
        }[];
      };
      fin_record_direct_payment: {
        Args: {
          _amount: number;
          _counterparty?: string;
          _currency: string;
          _customer: string;
          _doc_date: string;
          _key: string;
          _method?: string;
          _notes?: string;
          _reservation: string;
          _supplier: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      fin_record_receipt: {
        Args: {
          _account: string;
          _allocations?: Json;
          _amount: number;
          _counterparty?: string;
          _customer: string;
          _doc_date: string;
          _key: string;
          _method: string;
          _notes?: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      fin_record_refund: {
        Args: {
          _account: string;
          _amount: number;
          _counterparty?: string;
          _doc_date: string;
          _key: string;
          _method: string;
          _notes?: string;
          _party: string;
          _side: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      fin_record_supplier_payment: {
        Args: {
          _account: string;
          _allocations?: Json;
          _amount: number;
          _counterparty?: string;
          _doc_date: string;
          _key: string;
          _method: string;
          _notes?: string;
          _supplier: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      fin_release_allocation: {
        Args: { _allocation: string; _reason: string };
        Returns: undefined;
      };
      fin_request_supplier_payment: {
        Args: {
          _allocations?: Json;
          _amount: number;
          _currency: string;
          _key: string;
          _notes?: string;
          _supplier: string;
        };
        Returns: Json;
      };
      fin_reservation_summary: { Args: { _reservation: string }; Returns: Json };
      fin_reverse: {
        Args: { _doc: string; _key: string; _reason: string };
        Returns: Json;
      };
      fin_search_documents: {
        Args: {
          _account?: string;
          _from?: string;
          _kind?: string;
          _limit?: number;
          _offset?: number;
          _party?: string;
          _q?: string;
          _status?: string;
          _to?: string;
        };
        Returns: {
          account_name: string;
          allocated: number;
          amount: number;
          counterparty_name: string;
          created_at: string;
          currency: string;
          doc_date: string;
          id: string;
          kind: string;
          method_name: string;
          notes: string;
          party_id: string;
          party_name: string;
          ref: string;
          reversal_of_ref: string;
          reversed_by_ref: string;
          status: string;
          supplier_name: string;
          to_account_name: string;
          total_count: number;
          transfer_ref: string;
        }[];
      };
      finance_review: {
        Args: { _action: string; _comment: string; _id: string };
        Returns: undefined;
      };
      find_rates: {
        Args: { _check_in: string; _check_out: string; _hotel: string };
        Returns: {
          approved_at: string | null;
          approved_by: string | null;
          cancellation_terms: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          extra_charges: number;
          hotel_id: string;
          id: string;
          meal_plan: string;
          min_sell_price: number;
          notes: string;
          occupancy: number;
          pricing_unit: Database["public"]["Enums"]["pricing_unit"];
          priority: number;
          room_type: string;
          source_request_id: string | null;
          status: Database["public"]["Enums"]["rate_status"];
          supplier_cost: number;
          supplier_quote_ref: string | null;
          taxes_note: string;
          updated_at: string;
          updated_by: string | null;
          valid_from: string;
          valid_to: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "hotel_rates";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      fiscal_years_overview: { Args: Record<PropertyKey, never>; Returns: Json };
      fixed_asset_buy: {
        Args: {
          _account: string;
          _amount: number;
          _cash: string;
          _cost_center?: string;
          _custodian?: string;
          _date: string;
          _key: string;
          _life: number;
          _location?: string;
          _name: string;
          _notes?: string;
          _payee?: string;
          _receipt_path?: string;
          _salvage?: number;
          _serial?: string;
        };
        Returns: Json;
      };
      fixed_asset_class_save: {
        Args: { _account: string; _life: number };
        Returns: undefined;
      };
      fixed_asset_dispose: {
        Args: { _date: string; _id: string; _reason: string };
        Returns: Json;
      };
      fixed_asset_from_expense: {
        Args: {
          _custodian?: string;
          _doc: string;
          _life: number;
          _location?: string;
          _name: string;
          _notes?: string;
          _salvage?: number;
          _serial?: string;
        };
        Returns: Json;
      };
      fixed_asset_opening: {
        Args: {
          _account: string;
          _accum?: number;
          _cost: number;
          _custodian?: string;
          _in_service: string;
          _key: string;
          _life: number;
          _location?: string;
          _name: string;
          _notes?: string;
          _salvage?: number;
          _serial?: string;
        };
        Returns: Json;
      };
      fixed_asset_opening_preview: {
        Args: {
          _cost: number;
          _in_service: string;
          _life: number;
          _salvage: number;
        };
        Returns: Json;
      };
      fixed_asset_schedule: { Args: { _id: string }; Returns: Json };
      fixed_asset_sell: {
        Args: {
          _buyer?: string;
          _cash: string;
          _date: string;
          _id: string;
          _key: string;
          _notes?: string;
          _price: number;
        };
        Returns: Json;
      };
      fixed_asset_update: {
        Args: {
          _custodian?: string;
          _id: string;
          _life: number;
          _location?: string;
          _name: string;
          _notes?: string;
          _salvage: number;
          _serial?: string;
        };
        Returns: undefined;
      };
      fixed_assets_overview: { Args: Record<PropertyKey, never>; Returns: Json };
      fx_exchange: {
        Args: {
          _amount: number;
          _date?: string;
          _from: string;
          _key: string;
          _notes?: string;
          _ref?: string;
          _to: string;
          _to_amount: number;
        };
        Returns: Json;
      };
      fx_overview: { Args: { _days?: number }; Returns: Json };
      fx_quote: {
        Args: { _from: string; _on?: string; _to: string };
        Returns: number;
      };
      fx_rate_set: {
        Args: { _currency: string; _date: string; _rate: number };
        Returns: Json;
      };
      fx_refresh: { Args: Record<PropertyKey, never>; Returns: Json };
      fx_revalue: { Args: { _key: string; _on: string }; Returns: string };
      fx_revalue_preview: { Args: { _on?: string }; Returns: Json };
      general_ledger: {
        Args: { _account: string; _from: string; _to: string };
        Returns: {
          booking_id: string;
          credit: number;
          debit: number;
          description: string;
          entry_date: string;
          entry_id: string;
          memo: string;
          ref: string;
          running: number;
          source: string;
          status: Database["public"]["Enums"]["journal_status"];
        }[];
      };
      gm_decisions_today: { Args: Record<PropertyKey, never>; Returns: Json };
      gm_inbox: { Args: Record<PropertyKey, never>; Returns: Json };
      group_supplier_settlement: {
        Args: { _currency: string; _reservation: string; _supplier: string };
        Returns: Json;
      };
      has_any_role: {
        Args: { _roles: Database["public"]["Enums"]["app_role"][] };
        Returns: boolean;
      };
      has_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"] };
        Returns: boolean;
      };
      hotel_agent_save: {
        Args: {
          _email?: string;
          _name: string;
          _notes?: string;
          _phone: string;
        };
        Returns: string;
      };
      hotel_booking_accounts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_number: string;
          bank_name: string;
          currency: string;
          id: string;
          kind: string;
          name: string;
        }[];
      };
      hotel_booking_amend: {
        Args: { _p: Json; _reason?: string; _reservation: string };
        Returns: Json;
      };
      hotel_booking_amend_external: {
        Args: { _line: Json; _reason?: string; _reservation: string };
        Returns: Json;
      };
      hotel_booking_amend_quote: {
        Args: { _p: Json; _reservation: string };
        Returns: Json;
      };
      hotel_booking_board: {
        Args: { _q?: string };
        Returns: {
          check_in: string;
          check_out: string;
          checked_in_at: string;
          cover_path: string;
          created_at: string;
          created_by_name: string;
          currency: string;
          customer_id: string;
          customer_name: string;
          customer_phone: string;
          due: number;
          hotel_confirmation_no: string;
          hotel_id: string;
          hotel_name: string;
          meal_plan: string;
          names_complete: boolean;
          nights: number;
          outstanding: number;
          paid: number;
          ref: string;
          refunded_at: string;
          reservation_id: string;
          rooms: Json;
          rooms_count: number;
          section: string;
          stage: string;
        }[];
      };
      hotel_booking_book: {
        Args: {
          _check_in: string;
          _check_out: string;
          _currency: string;
          _customer?: string;
          _hotel: string;
          _meal_plan: string;
          _new_customer?: Json;
          _notes?: string;
          _rooms: Json;
          _sell_total?: number;
        };
        Returns: Json;
      };
      hotel_booking_cancel: {
        Args: { _reason: string; _reservation: string };
        Returns: undefined;
      };
      hotel_booking_cancel_settle: {
        Args: {
          _customer_fee: number;
          _reason: string;
          _reservation: string;
          _supplier_fee: number;
        };
        Returns: Json;
      };
      hotel_booking_catalog: {
        Args: Record<PropertyKey, never>;
        Returns: {
          address: string;
          cover_path: string;
          destination: string;
          destination_id: string;
          from_currency: string;
          from_price: number;
          governorate: string;
          governorate_id: string;
          id: string;
          name: string;
          offers: Json;
          phone: string;
          room_types: Json;
          stars: number;
        }[];
      };
      hotel_booking_check_in: {
        Args: { _note?: string; _reservation: string };
        Returns: undefined;
      };
      hotel_booking_check_in_collect: {
        Args: { _collected?: number; _note: string; _reservation: string };
        Returns: undefined;
      };
      hotel_booking_check_out: {
        Args: { _note?: string; _reservation: string };
        Returns: undefined;
      };
      hotel_booking_child_quote: {
        Args: {
          _check_in: string;
          _check_out: string;
          _currency: string;
          _customer: string;
          _hotel: string;
          _meal: string;
          _rooms: Json;
        };
        Returns: Json;
      };
      hotel_booking_create: {
        Args: {
          _check_in: string;
          _check_out: string;
          _currency: string;
          _customer?: string;
          _hotel: string;
          _meal_plan: string;
          _new_customer?: Json;
          _notes?: string;
          _rooms: Json;
        };
        Returns: Json;
      };
      hotel_booking_credit_approve: {
        Args: { _note?: string; _reservation: string };
        Returns: Json;
      };
      hotel_booking_detail: { Args: { _reservation: string }; Returns: Json };
      hotel_booking_flags: {
        Args: Record<PropertyKey, never>;
        Returns: {
          pending_transfers: number;
          rejected_transfers: number;
          reservation_id: string;
        }[];
      };
      hotel_booking_hotel_confirm: {
        Args: { _confirmation_no: string; _reservation: string };
        Returns: undefined;
      };
      hotel_booking_price_request: {
        Args: {
          _addons: Json;
          _reason: string;
          _reservation: string;
          _sell_total: number;
          _units: Json;
        };
        Returns: Json;
      };
      hotel_booking_record_payment: {
        Args: {
          _account: string;
          _amount: number;
          _doc_date?: string;
          _key: string;
          _method: string;
          _notes?: string;
          _receiver?: string;
          _reservation: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      hotel_booking_refund: {
        Args: {
          _account: string;
          _counterparty?: string;
          _doc_date?: string;
          _key: string;
          _method: string;
          _notes?: string;
          _reservation: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      hotel_booking_refund_fx: {
        Args: {
          _account: string;
          _counterparty?: string;
          _doc_date?: string;
          _fee?: number;
          _key: string;
          _method: string;
          _notes?: string;
          _paid?: number;
          _reservation: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      hotel_booking_return_in: {
        Args: { _note: string; _reservation: string };
        Returns: undefined;
      };
      hotel_booking_return_leg: {
        Args: { _reservation: string };
        Returns: Json;
      };
      hotel_booking_rooming_import: {
        Args: { _reservation: string; _rooms: Json };
        Returns: Json;
      };
      hotel_booking_send_to_hotel: {
        Args: { _reservation: string };
        Returns: undefined;
      };
      hotel_booking_set_confirmation: {
        Args: { _confirmation_no: string; _reservation: string };
        Returns: undefined;
      };
      hotel_booking_set_rooms: {
        Args: { _reason?: string; _reservation: string; _rooms: Json };
        Returns: Json;
      };
      hotel_booking_sources: { Args: Record<PropertyKey, never>; Returns: Json };
      hotel_booking_switch: {
        Args: { _payload: Json; _reason: string; _reservation: string };
        Returns: Json;
      };
      hotel_calendar: {
        Args: {
          _currency?: string;
          _customer?: string;
          _from: string;
          _hotel: string;
          _meal?: string;
          _supplier?: string;
          _to: string;
        };
        Returns: {
          allotment: number;
          available: number;
          booked: number;
          cost_price: number;
          night: string;
          room_code: string;
          room_type_id: string;
          sell_price: number;
          sell_scope: string;
          sell_special: boolean;
          stop_sale: boolean;
          weekend: boolean;
        }[];
      };
      hotel_child_policy: { Args: { _hotel: string }; Returns: Json };
      hotel_child_policy_save: {
        Args: { _hotel: string; _policy: Json };
        Returns: Json;
      };
      hotel_early_exit_decide: {
        Args: {
          _approve: boolean;
          _customer_fee: number;
          _hotel_fee: number;
          _note: string;
          _request: string;
        };
        Returns: Json;
      };
      hotel_early_exit_list: {
        Args: { _reservation?: string; _status?: string };
        Returns: Json;
      };
      hotel_early_exit_quote: {
        Args: {
          _new_out: string;
          _reservation: string;
          _room_type: string;
          _unit: number;
        };
        Returns: Json;
      };
      hotel_early_exit_request: {
        Args: {
          _customer_fee: number;
          _hotel_fee: number;
          _new_out: string;
          _reason: string;
          _refund: Json;
          _reservation: string;
          _room_type: string;
          _unit: number;
        };
        Returns: Json;
      };
      hotel_ensure_supplier: { Args: { _hotel: string }; Returns: string };
      hotel_find_duplicates: {
        Args: { _cr: string; _exclude?: string; _name: string; _tax: string };
        Returns: {
          code: string;
          id: string;
          match: string;
          name: string;
        }[];
      };
      hotel_missing_documents: { Args: { _hotel: string }; Returns: string[] };
      hotel_photo_add: {
        Args: {
          _caption?: string;
          _hotel: string;
          _path: string;
          _room?: string;
        };
        Returns: string;
      };
      hotel_photo_set: { Args: { _id: string; _p: Json }; Returns: undefined };
      hotel_photos_order: {
        Args: { _hotel: string; _ids: string[] };
        Returns: undefined;
      };
      hotel_profile: { Args: { _hotel: string }; Returns: Json };
      hotel_profile_save: { Args: { _hotel: string; _p: Json }; Returns: Json };
      hotel_quick_add:
        | {
            Args: {
              _address?: string;
              _city?: string;
              _email?: string;
              _name: string;
              _phone?: string;
              _stars?: number;
            };
            Returns: Json;
          }
        | {
            Args: {
              _address: string;
              _city: string;
              _contact_name: string;
              _email: string;
              _name: string;
              _phone: string;
              _stars: number;
            };
            Returns: Json;
          };
      hotel_room_arrivals: { Args: { _reservation: string }; Returns: Json };
      hotel_room_info: { Args: { _reservation: string }; Returns: Json };
      hotel_room_info_set: {
        Args: {
          _guest: string;
          _phone: string;
          _reservation: string;
          _room_no: string;
          _room_type: string;
          _unit: number;
        };
        Returns: undefined;
      };
      hotel_room_mark: {
        Args: { _marks: Json; _reservation: string };
        Returns: Json;
      };
      hotel_room_mark_collect: {
        Args: {
          _collected: number;
          _marks: Json;
          _note: string;
          _reservation: string;
        };
        Returns: Json;
      };
      hotel_room_move: {
        Args: {
          _customer_fee: number;
          _hotel_fee: number;
          _in: string;
          _out: string;
          _pay_date: string;
          _pay_way: string;
          _reason: string;
          _reservation: string;
          _room_type: string;
          _sell: number;
          _unit: number;
        };
        Returns: Json;
      };
      hotel_room_move_quote: {
        Args: {
          _in: string;
          _out: string;
          _reservation: string;
          _room_type: string;
          _unit: number;
        };
        Returns: Json;
      };
      hotel_room_noshow_decide: {
        Args: {
          _approve: boolean;
          _customer_fee: number;
          _hotel_fee: number;
          _note: string;
          _pay_date?: string;
          _request: string;
        };
        Returns: Json;
      };
      hotel_room_noshow_list: { Args: { _status?: string }; Returns: Json };
      hotel_room_noshow_request: {
        Args: {
          _customer_fee: number;
          _hotel_fee: number;
          _pay_date?: string;
          _pay_way?: string;
          _reason: string;
          _refund: Json;
          _reservation: string;
        };
        Returns: Json;
      };
      hotel_room_settlement: { Args: { _reservation: string }; Returns: Json };
      hotel_set_status: {
        Args: { _dry?: boolean; _hotel: string; _status: string };
        Returns: Json;
      };
      hr_attendance_decide: {
        Args: { _approve: boolean; _id: string; _note?: string };
        Returns: undefined;
      };
      hr_config: { Args: Record<PropertyKey, never>; Returns: Json };
      hr_config_save: {
        Args: { _holiday?: Json; _location?: Json; _settings?: Json };
        Returns: undefined;
      };
      hr_cycle_save: {
        Args: {
          _from: string;
          _id?: string;
          _name: string;
          _status?: string;
          _to: string;
        };
        Returns: string;
      };
      hr_cycles: { Args: Record<PropertyKey, never>; Returns: Json };
      hr_day_mark: {
        Args: { _day: string; _note?: string; _status: string; _user: string };
        Returns: Json;
      };
      hr_day_mark_history: {
        Args: { _from?: string; _to?: string; _user: string };
        Returns: Json;
      };
      hr_employee_save: {
        Args: { _p: Json; _user: string };
        Returns: undefined;
      };
      hr_employees_list: { Args: Record<PropertyKey, never>; Returns: Json };
      hr_leave_cancel: { Args: { _id: string }; Returns: undefined };
      hr_leave_decide: {
        Args: { _approve: boolean; _id: string; _note?: string };
        Returns: undefined;
      };
      hr_leave_request: {
        Args: { _from: string; _kind: string; _reason?: string; _to: string };
        Returns: string;
      };
      hr_leave_request_for: {
        Args: {
          _from: string;
          _kind: string;
          _reason?: string;
          _to: string;
          _user: string;
        };
        Returns: string;
      };
      hr_leaves: { Args: { _scope?: string }; Returns: Json };
      hr_marks_due: { Args: Record<PropertyKey, never>; Returns: Json };
      hr_payroll_apply: { Args: { _month: string }; Returns: number };
      hr_payroll_preview: { Args: { _month?: string }; Returns: Json };
      hr_process_begin: {
        Args: { _kind: string; _user: string };
        Returns: number;
      };
      hr_processes: { Args: Record<PropertyKey, never>; Returns: Json };
      hr_punch: {
        Args: {
          _accuracy: number;
          _kind: string;
          _lat: number;
          _lng: number;
          _reason?: string;
        };
        Returns: Json;
      };
      hr_review_save: {
        Args: {
          _comment?: string;
          _cycle: string;
          _improve?: string;
          _scores: Json;
          _strengths?: string;
          _submit?: boolean;
          _user: string;
        };
        Returns: undefined;
      };
      hr_reviews_list: { Args: { _cycle: string }; Returns: Json };
      hr_sheet: {
        Args: { _from: string; _to: string; _user?: string };
        Returns: Json;
      };
      hr_staff_nologin_create: {
        Args: {
          _attendance_by: string;
          _department?: string;
          _hire_date?: string;
          _job_title?: string;
          _name: string;
          _phone?: string;
        };
        Returns: string;
      };
      hr_task_set: {
        Args: { _done: boolean; _id: string; _note?: string };
        Returns: undefined;
      };
      hr_tasks_of: { Args: { _user: string }; Returns: Json };
      hr_template_save: { Args: { _p: Json }; Returns: undefined };
      hr_today: { Args: Record<PropertyKey, never>; Returns: Json };
      inhouse_bookings: {
        Args: {
          _from?: string;
          _hotel?: string;
          _status?: string;
          _to?: string;
        };
        Returns: Json;
      };
      inhouse_overview: {
        Args: { _from?: string; _hotel?: string; _to?: string };
        Returns: Json;
      };
      inhouse_report: {
        Args: { _from?: string; _hotel?: string; _to?: string };
        Returns: Json;
      };
      installments_late: { Args: Record<PropertyKey, never>; Returns: Json };
      is_active_member: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_staff: { Args: Record<PropertyKey, never>; Returns: boolean };
      kpi_my_dept: { Args: Record<PropertyKey, never>; Returns: string };
      kpi_person: {
        Args: { _month?: string; _months?: number; _user?: string };
        Returns: Json;
      };
      kpi_set_target: {
        Args: {
          _metric: string;
          _month: string;
          _target: number;
          _user: string;
        };
        Returns: undefined;
      };
      kpi_team: {
        Args: { _demo?: boolean; _dept?: string; _month?: string };
        Returns: {
          avatar_path: string;
          dept: string;
          full_name: string;
          is_demo: boolean;
          job_title: string;
          metrics: Json;
          rank: number;
          score: number;
          user_id: string;
        }[];
      };
      ledger_account_lines: {
        Args: {
          _account: string;
          _currency?: string;
          _from?: string;
          _party?: string;
          _to?: string;
        };
        Returns: Json;
      };
      ledger_account_save: { Args: { p: Json }; Returns: string };
      ledger_accounts_list: {
        Args: { _currency?: string; _to?: string };
        Returns: {
          balance: number;
          code: string;
          id: string;
          is_active: boolean;
          is_cash: boolean;
          is_group: boolean;
          lines: number;
          name: string;
          notes: string;
          parent_id: string;
          system_key: string;
          type: string;
        }[];
      };
      ledger_entries_list: {
        Args: {
          _account?: string;
          _from?: string;
          _limit?: number;
          _q?: string;
          _source?: string;
          _to?: string;
        };
        Returns: Json;
      };
      ledger_lock: { Args: { _date: string }; Returns: string };
      ledger_manual_entry: {
        Args: {
          _currency: string;
          _date: string;
          _key: string;
          _lines: Json;
          _memo: string;
        };
        Returns: string;
      };
      ledger_monthly: {
        Args: { _currency?: string; _from: string; _to: string };
        Returns: {
          account_id: string;
          amount: number;
          month: string;
        }[];
      };
      ledger_party_split: {
        Args: { _currency?: string; _to?: string };
        Returns: {
          account: string;
          amount: number;
          parties: number;
          side: string;
        }[];
      };
      ledger_reverse: {
        Args: { _date: string; _entry: string; _reason: string };
        Returns: string;
      };
      ledger_settings_get: { Args: Record<PropertyKey, never>; Returns: Json };
      ledger_trial_balance: {
        Args: { _currency?: string; _from?: string; _to?: string };
        Returns: {
          account_id: string;
          closing: number;
          credit: number;
          debit: number;
          opening: number;
        }[];
      };
      list_receiving_accounts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_name: string;
          bank_name: string;
          code: string;
          currency: string;
          id: string;
        }[];
      };
      md_ident_key: { Args: { _value: string }; Returns: string };
      md_like_escape: { Args: { _value: string }; Returns: string };
      md_name_key: { Args: { _value: string }; Returns: string };
      min_margins_get: { Args: Record<PropertyKey, never>; Returns: Json };
      min_margins_save: { Args: { _items: Json }; Returns: Json };
      my_cash_accounts: { Args: Record<PropertyKey, never>; Returns: Json };
      my_cash_checks: {
        Args: { _account: string; _status?: string };
        Returns: {
          account_name: string;
          account_number: string;
          amount: number;
          bank_name: string;
          booking_ref: string;
          check_in: string;
          check_out: string;
          cover_path: string;
          currency: string;
          customer_name: string;
          customer_phone: string;
          doc_date: string;
          document_id: string;
          hotel_name: string;
          method: string;
          note: string;
          own: boolean;
          recorded_at: string;
          recorded_by: string;
          ref: string;
          reservation_id: string;
          reversal_ref: string;
          reviewed_at: string;
          reviewed_by: string;
          status: string;
          transfer_ref: string;
        }[];
      };
      my_cash_movements: {
        Args: {
          _account: string;
          _from?: string;
          _limit?: number;
          _offset?: number;
          _to?: string;
        };
        Returns: {
          amount: number;
          balance: number;
          created_at: string;
          description: string;
          direction: number;
          document_id: string;
          id: string;
          kind: string;
          movement_date: string;
          party_name: string;
          ref: string;
          total_count: number;
        }[];
      };
      my_commissions: { Args: Record<PropertyKey, never>; Returns: Json };
      my_custodies: { Args: Record<PropertyKey, never>; Returns: Json };
      my_request_replies: { Args: Record<PropertyKey, never>; Returns: Json };
      my_request_replies_seen: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      my_strategy_decisions: { Args: Record<PropertyKey, never>; Returns: Json };
      my_strategy_targets: { Args: { _asof?: string }; Returns: Json };
      notif_count: { Args: Record<PropertyKey, never>; Returns: number };
      notif_list: { Args: { _filter?: string; _limit?: number }; Returns: Json };
      notif_mark: {
        Args: { _ids?: string[]; _read?: boolean };
        Returns: undefined;
      };
      notif_star: { Args: { _id: string; _on?: boolean }; Returns: undefined };
      other_income_list: {
        Args: { _from?: string; _to?: string };
        Returns: Json;
      };
      other_income_record: {
        Args: {
          _account: string;
          _amount: number;
          _cash: string;
          _cost_center: string;
          _date: string;
          _key: string;
          _notes?: string;
          _payer?: string;
          _receipt_path?: string;
        };
        Returns: Json;
      };
      party_addition_add: {
        Args: {
          _amount: number;
          _currency: string;
          _key: string;
          _party: string;
          _reason: string;
          _side: string;
        };
        Returns: Json;
      };
      party_adjustment_cancel: {
        Args: { _id: string; _kind: string; _reason: string };
        Returns: Json;
      };
      party_archive: {
        Args: { _party: string; _reason: string };
        Returns: Json;
      };
      party_archive_check: { Args: { _party: string }; Returns: Json };
      party_archived_list: { Args: Record<PropertyKey, never>; Returns: Json };
      party_delete: { Args: { _party: string; _reason: string }; Returns: Json };
      party_discount_add: {
        Args: {
          _amount: number;
          _currency: string;
          _key: string;
          _party: string;
          _reason: string;
          _side: string;
        };
        Returns: Json;
      };
      party_discounts_list: { Args: { _party: string }; Returns: Json };
      party_key_contacts: {
        Args: { _hotel?: string; _party: string };
        Returns: Json;
      };
      party_key_contacts_save: {
        Args: { _contacts: Json; _hotel?: string; _party: string };
        Returns: Json;
      };
      party_make_customer: {
        Args: { _kind: string; _party: string };
        Returns: Json;
      };
      party_net: { Args: { _party: string }; Returns: Json };
      party_netting: {
        Args: {
          _amount: number;
          _currency: string;
          _key: string;
          _note: string;
          _party: string;
        };
        Returns: Json;
      };
      party_offset: {
        Args: {
          _amount: number;
          _currency: string;
          _key: string;
          _note: string;
          _party: string;
        };
        Returns: Json;
      };
      party_offset_rooms: { Args: { _party: string }; Returns: Json };
      party_opening_add: {
        Args: {
          _amount: number;
          _currency: string;
          _date: string;
          _key: string;
          _kind: string;
          _note: string;
          _party: string;
          _side: string;
        };
        Returns: Json;
      };
      party_opening_cancel: {
        Args: { _id: string; _reason: string };
        Returns: Json;
      };
      party_openings_list: { Args: { _party: string }; Returns: Json };
      party_page_of: {
        Args: { _party?: string; _reservation?: string };
        Returns: Json;
      };
      party_price_compare: { Args: { _party: string }; Returns: Json };
      party_restore: { Args: { _party: string }; Returns: Json };
      party_side_check: {
        Args: { _party: string; _side: string };
        Returns: Json;
      };
      party_side_remove: {
        Args: { _party: string; _reason: string; _side: string };
        Returns: Json;
      };
      party_statement_detail: {
        Args: {
          _currency: string;
          _from?: string;
          _party: string;
          _side: string;
          _to?: string;
        };
        Returns: Json;
      };
      party_volume: { Args: { _party: string; _side: string }; Returns: Json };
      pay_expense: { Args: { _id: string; p: Json }; Returns: undefined };
      pay_supplier: { Args: { p: Json }; Returns: string };
      payables_aging: {
        Args: Record<PropertyKey, never>;
        Returns: {
          d1_30: number;
          d31_60: number;
          d61_90: number;
          d90_plus: number;
          hotel_id: string;
          hotel_name: string;
          not_due: number;
          total: number;
        }[];
      };
      payables_open_requests: { Args: { _ids: string[] }; Returns: Json };
      payment_terms_lookup: {
        Args: { _hotels?: string[]; _parties?: string[] };
        Returns: Json;
      };
      payment_terms_save: { Args: { _p: Json }; Returns: Json };
      payroll_adjust: {
        Args: {
          _amount: number;
          _kind: string;
          _month: string;
          _reason: string;
          _user: string;
        };
        Returns: string;
      };
      payroll_adjust_cancel: { Args: { _id: string }; Returns: undefined };
      payroll_approve: {
        Args: { _month: string; _notes?: string };
        Returns: string;
      };
      payroll_cancel: {
        Args: { _reason: string; _run: string };
        Returns: undefined;
      };
      payroll_month: { Args: { _month?: string }; Returns: Json };
      payroll_pay: {
        Args: {
          _cash: string;
          _date?: string;
          _key: string;
          _line: string;
          _ref?: string;
        };
        Returns: Json;
      };
      payroll_staff: { Args: Record<PropertyKey, never>; Returns: Json };
      post_journal: { Args: { _id: string }; Returns: undefined };
      price_amend_get: { Args: { _reservation: string }; Returns: Json };
      price_amend_withdraw: { Args: { _id: string }; Returns: undefined };
      price_approval_decide: {
        Args: { _approve: boolean; _id: string; _note?: string };
        Returns: Json;
      };
      price_approval_get: { Args: { _reservation: string }; Returns: Json };
      price_approval_request: {
        Args: { _reason: string; _reservation: string };
        Returns: string;
      };
      price_holds: { Args: Record<PropertyKey, never>; Returns: Json };
      price_waiting_ids: { Args: { _ids: string[] }; Returns: Json };
      pricing_request_add_offer: {
        Args: {
          _accommodation: string;
          _cost_child: number;
          _cost_rooms: Json;
          _currency: string;
          _meal_plan: string;
          _notes?: string;
          _offer_valid_until: string;
          _request: string;
          _sell_child: number;
          _sell_rooms: Json;
          _supplier: string;
          _valid_from: string;
          _valid_to: string;
        };
        Returns: string;
      };
      pricing_request_add_option: {
        Args: {
          _accommodation: string;
          _cost_child_factor: number;
          _cost_dbl: number;
          _cost_overrides: Json;
          _cost_sgl_factor: number;
          _cost_tbl_discount: number;
          _currency: string;
          _meal_plan: string;
          _notes?: string;
          _offer_valid_until: string;
          _request: string;
          _sell_child_factor: number;
          _sell_dbl: number;
          _sell_overrides: Json;
          _sell_sgl_factor: number;
          _sell_tbl_discount: number;
          _supplier: string;
          _valid_from: string;
          _valid_to: string;
        };
        Returns: string;
      };
      pricing_request_transition: {
        Args: {
          _action: string;
          _note?: string;
          _option?: string;
          _request: string;
        };
        Returns: undefined;
      };
      profile_set_avatar: {
        Args: { _job_title?: string; _path: string; _user?: string };
        Returns: undefined;
      };
      profit_and_loss: {
        Args: { _from: string; _to: string };
        Returns: {
          account_id: string;
          account_type: Database["public"]["Enums"]["account_type"];
          amount: number;
          code: string;
          name: string;
        }[];
      };
      quote_stay: {
        Args: {
          _accommodation: string;
          _check_in: string;
          _check_out: string;
          _currency?: string;
          _customer: string;
          _meal_plan?: string;
          _supplier: string;
        };
        Returns: Json;
      };
      quote_transfer: {
        Args: {
          _currency?: string;
          _customer: string;
          _date: string;
          _from: string;
          _supplier: string;
          _to: string;
          _vehicle: string;
        };
        Returns: Json;
      };
      receivables: { Args: Record<PropertyKey, never>; Returns: Json };
      receivables_aging: {
        Args: Record<PropertyKey, never>;
        Returns: {
          client_id: string;
          client_name: string;
          current_due: number;
          d1_30: number;
          d31_60: number;
          d61_90: number;
          d90_plus: number;
          total: number;
        }[];
      };
      receivables_meta: {
        Args: { _from?: string; _to?: string };
        Returns: Json;
      };
      record_payment: { Args: { _booking: string; p: Json }; Returns: string };
      record_supplier_invoice: { Args: { p: Json }; Returns: string };
      recurring_expense_save: { Args: { p: Json }; Returns: string };
      refund_accounts: { Args: { _party: string }; Returns: Json };
      refund_client: { Args: { p: Json }; Returns: string };
      request_date_change: {
        Args: { _booking: string; p: Json };
        Returns: string;
      };
      reservation_action: {
        Args: { _action: string; _id: string; _note: string };
        Returns: undefined;
      };
      reservation_add_extra: {
        Args: {
          _cost_unit?: number;
          _currency: string;
          _description: string;
          _notes?: string;
          _qty: number;
          _reservation: string;
          _sell_unit: number;
          _service_date: string;
          _supplier: string;
        };
        Returns: string;
      };
      reservation_add_stay: {
        Args: {
          _accommodation: string;
          _adjustment_reason?: string;
          _check_in: string;
          _check_out: string;
          _child_sell_unit?: number;
          _children?: number;
          _currency: string;
          _free_rooms?: number;
          _manual_costs?: Json;
          _meal_plan: string;
          _notes?: string;
          _price_note?: string;
          _reservation: string;
          _rooms: Json;
          _sell_adjustment?: number;
          _supplier: string;
        };
        Returns: string;
      };
      reservation_add_transfer: {
        Args: {
          _adjustment_reason?: string;
          _currency: string;
          _manual_cost_per_seat?: number;
          _notes?: string;
          _price_note?: string;
          _reservation: string;
          _route_from: string;
          _route_to: string;
          _seats: number;
          _sell_adjustment?: number;
          _sell_per_seat?: number;
          _service_date: string;
          _service_time: string;
          _supplier: string;
          _vehicle: string;
        };
        Returns: string;
      };
      reservation_amend_sell: {
        Args: { _kind: string; _line: string; _reason: string; _values: Json };
        Returns: undefined;
      };
      reservation_assign: {
        Args: { _note?: string; _reservation: string; _to: string };
        Returns: number;
      };
      reservation_assign_all: {
        Args: { _dry?: boolean; _from: string; _note?: string; _to: string };
        Returns: Json;
      };
      reservation_assignees: { Args: Record<PropertyKey, never>; Returns: Json };
      reservation_create: {
        Args: {
          _adults?: number;
          _children?: number;
          _customer: string;
          _lead_guest?: string;
          _notes?: string;
          _ops_notes?: string;
          _pricing_request?: string;
          _source?: string;
        };
        Returns: Json;
      };
      reservation_helper_set: {
        Args: { _on: boolean; _reservation: string; _user: string };
        Returns: number;
      };
      reservation_line_status: {
        Args: {
          _cancel_fee?: number;
          _cancel_fee_cost?: number;
          _confirmation_no?: string;
          _kind: string;
          _line: string;
          _reason?: string;
          _status: string;
        };
        Returns: undefined;
      };
      reservation_owners: { Args: Record<PropertyKey, never>; Returns: Json };
      reservation_remove_draft_line: {
        Args: { _kind: string; _line: string };
        Returns: undefined;
      };
      reservation_remove_guest: { Args: { _id: string }; Returns: undefined };
      reservation_save_guest: {
        Args: {
          _full_name: string;
          _guest_type?: string;
          _id: string;
          _notes?: string;
          _phone?: string;
          _reservation: string;
          _stay: string;
        };
        Returns: string;
      };
      reservation_set_cost: {
        Args: { _kind: string; _line: string; _reason: string; _values: Json };
        Returns: undefined;
      };
      reservation_set_status: {
        Args: { _action: string; _id: string; _reason?: string };
        Returns: undefined;
      };
      reservation_update_header: {
        Args: {
          _adults?: number;
          _children?: number;
          _id: string;
          _lead_guest?: string;
          _notes?: string;
          _ops_notes?: string;
          _source?: string;
        };
        Returns: undefined;
      };
      respond_price_request: { Args: { _id: string; p: Json }; Returns: string };
      return_rate_to_draft: {
        Args: { _id: string; _note: string };
        Returns: undefined;
      };
      reverse_journal: {
        Args: { _date: string; _id: string; _reason: string };
        Returns: string;
      };
      run_daily_jobs: { Args: Record<PropertyKey, never>; Returns: Json };
      save_bank_account: { Args: { p: Json }; Returns: string };
      save_booking: { Args: { p: Json }; Returns: string };
      save_client: { Args: { p: Json }; Returns: string };
      save_gl_account: { Args: { p: Json }; Returns: string };
      save_hotel: { Args: { p: Json }; Returns: string };
      save_manual_journal: { Args: { p: Json }; Returns: string };
      save_rate: { Args: { p: Json }; Returns: string };
      save_settings: { Args: { p: Json }; Returns: undefined };
      search_hotel_offers: {
        Args: {
          _check_in: string;
          _check_out: string;
          _currency?: string;
          _customer?: string;
          _destination?: string;
          _governorate?: string;
          _max_avg?: number;
          _meal_plan?: string;
          _only_available?: boolean;
          _q?: string;
          _rooms?: number;
          _stars?: number;
        };
        Returns: {
          accommodation_id: string;
          available: number;
          avg_per_night: number;
          complete: boolean;
          contract_mode: string;
          destination: string;
          governorate: string;
          hotel_name: string;
          meal_plan: string;
          nights: number;
          priced: boolean;
          room_code: string;
          room_name: string;
          room_type_id: string;
          stars: number;
          stop_sale: boolean;
          supplier_party_id: string;
          total: number;
          tracked: boolean;
        }[];
      };
      search_parties: {
        Args: {
          _category?: string;
          _kind?: string;
          _limit?: number;
          _offset?: number;
          _q?: string;
          _status?: string;
        };
        Returns: {
          category_id: string;
          category_name: string;
          code: string;
          id: string;
          is_customer: boolean;
          is_supplier: boolean;
          name: string;
          phone: string;
          status: string;
          supplier_types: string[];
          total_count: number;
        }[];
      };
      search_reservations: {
        Args: {
          _accommodation?: string;
          _customer?: string;
          _date_from?: string;
          _date_to?: string;
          _limit?: number;
          _offset?: number;
          _q?: string;
          _status?: string;
        };
        Returns: {
          created_at: string;
          customer_code: string;
          customer_name: string;
          customer_party_id: string;
          first_date: string;
          hotels: string;
          id: string;
          last_date: string;
          lead_guest: string;
          open_lines: number;
          ref: string;
          requested_lines: number;
          status: string;
          total_count: number;
          totals: Json;
        }[];
      };
      service_booking_create: {
        Args: {
          _cost: number;
          _currency: string;
          _customer?: string;
          _details: Json;
          _guest_names: Json;
          _kind: string;
          _new_customer?: Json;
          _notes?: string;
          _persons: number;
          _sell: number;
          _service_date: string;
          _supplier: string;
          _title: string;
        };
        Returns: Json;
      };
      service_booking_update:
        | {
            Args: {
              _cost?: number;
              _details?: Json;
              _guest_names?: Json;
              _persons?: number;
              _reason?: string;
              _reservation: string;
              _sell?: number;
              _service_date?: string;
            };
            Returns: Json;
          }
        | {
            Args: {
              _cost: number;
              _details: Json;
              _guest_names: Json;
              _persons: number;
              _reason: string;
              _refund: Json;
              _reservation: string;
              _sell: number;
              _service_date: string;
            };
            Returns: Json;
          };
      service_offer_can_edit: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      service_offer_save: { Args: { _offer: Json }; Returns: string };
      service_offers_list: {
        Args: { _all?: boolean; _kind?: string; _on?: string; _q?: string };
        Returns: Json;
      };
      service_requirement_save: {
        Args: { _items: Json; _scope: Json };
        Returns: Json;
      };
      service_requirements_list: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      service_supplier_save: {
        Args: {
          _email: string;
          _is_customer: boolean;
          _name: string;
          _notes?: string;
          _party: string;
          _phone: string;
          _services: Json;
        };
        Returns: string;
      };
      service_suppliers: {
        Args: {
          _country?: string;
          _from?: string;
          _kind?: string;
          _q?: string;
          _to?: string;
        };
        Returns: {
          also_customer: boolean;
          code: string;
          email: string;
          name: string;
          party_id: string;
          phone: string;
          services: Json;
        }[];
      };
      set_allotment: {
        Args: {
          _from: string;
          _hotel: string;
          _note?: string;
          _room_type: string;
          _rooms?: number;
          _stop_sale?: boolean;
          _to: string;
          _weekdays?: number[];
        };
        Returns: Json;
      };
      set_reconciled: {
        Args: { _ids: string[]; _value: boolean };
        Returns: number;
      };
      set_user_active: {
        Args: { _active: boolean; _user: string };
        Returns: undefined;
      };
      set_user_roles: {
        Args: {
          _roles: Database["public"]["Enums"]["app_role"][];
          _user: string;
        };
        Returns: undefined;
      };
      staff_advance_give: {
        Args: {
          _amount: number;
          _cash: string;
          _date?: string;
          _installment: number;
          _key: string;
          _reason?: string;
          _ref?: string;
          _user: string;
        };
        Returns: Json;
      };
      staff_list: { Args: Record<PropertyKey, never>; Returns: Json };
      staff_overview:
        | { Args: { _user: string }; Returns: Json }
        | {
            Args: { _demo: boolean; _from: string; _to: string; _user: string };
            Returns: Json;
          };
      staff_pay_save: {
        Args: {
          _active?: boolean;
          _allowance: number;
          _base: number;
          _by_kind: Json;
          _notes?: string;
          _pct: number;
          _user: string;
        };
        Returns: undefined;
      };
      staff_pick: {
        Args: Record<PropertyKey, never>;
        Returns: {
          full_name: string;
          id: string;
        }[];
      };
      stay_room_price: {
        Args: {
          _code: string;
          _dbl: number;
          _overrides: Json;
          _sgl_factor: number;
          _tbl_discount: number;
        };
        Returns: number;
      };
      strategy_alert_board: { Args: { _to?: string }; Returns: Json };
      strategy_alert_settings_save: {
        Args: { _enabled?: boolean; _kind: string; _settings: Json };
        Returns: Json;
      };
      strategy_alerts: { Args: { _to?: string }; Returns: Json };
      strategy_completion: { Args: Record<PropertyKey, never>; Returns: Json };
      strategy_customer_detail: {
        Args: { _customer: string; _from?: string; _to?: string };
        Returns: Json;
      };
      strategy_customers: {
        Args: { _from?: string; _to?: string };
        Returns: Json;
      };
      strategy_decision_close: {
        Args: { _cancel?: boolean; _id: string; _outcome: string };
        Returns: Json;
      };
      strategy_decision_save: {
        Args: {
          _assignee: string;
          _decision: string;
          _key: string;
          _kind: string;
          _label: string;
          _review_on: string;
          _snapshot: Json;
        };
        Returns: Json;
      };
      strategy_explain: {
        Args: { _filter?: Json; _from?: string; _metric: string; _to?: string };
        Returns: Json;
      };
      strategy_overview: {
        Args: { _from?: string; _to?: string };
        Returns: Json;
      };
      strategy_plan_approve: {
        Args: { _reason?: string; _version: string };
        Returns: Json;
      };
      strategy_plan_create: {
        Args: { _from: string; _name: string; _to: string };
        Returns: Json;
      };
      strategy_plan_discard: { Args: { _version: string }; Returns: undefined };
      strategy_plan_get: { Args: { _version: string }; Returns: Json };
      strategy_plan_progress: {
        Args: { _asof?: string; _plan?: string };
        Returns: Json;
      };
      strategy_plan_revise: { Args: { _plan: string }; Returns: Json };
      strategy_plan_save: {
        Args: { _content: Json; _name?: string; _version: string };
        Returns: Json;
      };
      strategy_plans: { Args: Record<PropertyKey, never>; Returns: Json };
      strategy_restate_month: {
        Args: { _month: string; _reason: string };
        Returns: Json;
      };
      strategy_staff: { Args: { _from?: string; _to?: string }; Returns: Json };
      strategy_staff_detail: {
        Args: { _from?: string; _to?: string; _user: string };
        Returns: Json;
      };
      strategy_tax: { Args: { _from: string; _to: string }; Returns: Json };
      strategy_vision: { Args: Record<PropertyKey, never>; Returns: Json };
      strategy_vision_save: {
        Args: { _mission: string; _values: string[]; _vision: string };
        Returns: Json;
      };
      submit_booking: { Args: { _id: string }; Returns: undefined };
      submit_expense: { Args: { p: Json }; Returns: string };
      submit_rate: { Args: { _id: string }; Returns: undefined };
      supplier_balances_due: { Args: Record<PropertyKey, never>; Returns: Json };
      supplier_bill_cancel: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      supplier_bill_create: {
        Args: {
          _currency: string;
          _date: string;
          _file_path: string;
          _invoice_no: string;
          _key: string;
          _lines: Json;
          _notes: string;
          _supplier: string;
        };
        Returns: Json;
      };
      supplier_bill_decide: {
        Args: { _action: string; _line: string; _note: string };
        Returns: Json;
      };
      supplier_bill_open_lines: { Args: { _supplier?: string }; Returns: Json };
      supplier_bills_list: {
        Args: { _q?: string; _status?: string };
        Returns: Json;
      };
      supplier_cheque_bounce: {
        Args: { _date?: string; _id: string; _reason: string };
        Returns: undefined;
      };
      supplier_cheque_bounce_decide: {
        Args: { _due?: string; _id: string; _note?: string; _way: string };
        Returns: undefined;
      };
      supplier_cheque_cancel: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      supplier_cheque_clear: {
        Args: { _date?: string; _id: string };
        Returns: Json;
      };
      supplier_cheque_decide: {
        Args: { _approve: boolean; _id: string; _note?: string };
        Returns: undefined;
      };
      supplier_cheque_endorse: {
        Args: {
          _customer_cheque: string;
          _note?: string;
          _party: string;
          _reservation: string;
        };
        Returns: Json;
      };
      supplier_cheque_events: { Args: { _id: string }; Returns: Json };
      supplier_cheque_issue: {
        Args: {
          _amount: number;
          _book: string;
          _due: string;
          _leaf: string;
          _note?: string;
          _party: string;
          _payee?: string;
          _reservation: string;
        };
        Returns: Json;
      };
      supplier_cheque_targets: { Args: { _party: string }; Returns: Json };
      supplier_cheques_gm_queue: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      supplier_cheques_list: {
        Args: { _party?: string; _q?: string; _status?: string };
        Returns: Json;
      };
      supplier_company_save: {
        Args: { _p: Json; _party: string };
        Returns: string;
      };
      supplier_directory: { Args: Record<PropertyKey, never>; Returns: Json };
      supplier_group_payables: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      supplier_group_settlements: { Args: { _supplier: string }; Returns: Json };
      supplier_insurance_apply: {
        Args: {
          _currency: string;
          _items: Json;
          _key: string;
          _party: string;
          _reason: string;
        };
        Returns: Json;
      };
      supplier_link_get: { Args: { _reservation: string }; Returns: string };
      supplier_link_ok: { Args: { _token: string }; Returns: boolean };
      supplier_link_submit: {
        Args: {
          _confirmation_no: string;
          _files: Json;
          _note?: string;
          _token: string;
        };
        Returns: Json;
      };
      supplier_link_view: { Args: { _token: string }; Returns: Json };
      supplier_offset_history: { Args: { _supplier: string }; Returns: Json };
      supplier_offset_run: {
        Args: { _currency: string; _supplier: string };
        Returns: number;
      };
      supplier_opening_dues: { Args: Record<PropertyKey, never>; Returns: Json };
      supplier_payables: {
        Args: Record<PropertyKey, never>;
        Returns: {
          cost: number;
          currency: string;
          customer_name: string;
          due_date: string;
          due_fixed: boolean;
          is_demo: boolean;
          kind: string;
          paid: number;
          ref: string;
          remaining: number;
          requested: number;
          reservation_id: string;
          stage: string;
          start_date: string;
          supplier_id: string;
          supplier_name: string;
          supplier_phone: string;
          terms_days: number;
          title: string;
        }[];
      };
      supplier_pool_apply: {
        Args: {
          _currency: string;
          _items: Json;
          _key: string;
          _party: string;
          _pool: string;
          _reason: string;
        };
        Returns: Json;
      };
      supplier_pool_move: {
        Args: {
          _amount: number;
          _currency: string;
          _from: string;
          _key: string;
          _party: string;
          _reason: string;
        };
        Returns: Json;
      };
      supplier_pool_back: {
        Args: {
          _account: string;
          _amount: number;
          _date: string;
          _key: string;
          _method: string;
          _party: string;
          _pool: string;
          _reason: string;
          _transfer_ref: string;
        };
        Returns: Json;
      };
      supplier_pools: { Args: { _parties: string[] }; Returns: Json };
      supplier_portal_comment: {
        Args: {
          _body: string;
          _files?: Json;
          _name?: string;
          _parent?: string;
          _ref: string;
          _scope: string;
          _token: string;
        };
        Returns: Json;
      };
      supplier_portal_comments: { Args: { _party: string }; Returns: Json };
      supplier_portal_create: {
        Args: {
          _currency: string;
          _expires_at: string;
          _from: string;
          _note?: string;
          _party: string;
          _snapshot: Json;
          _to: string;
        };
        Returns: Json;
      };
      supplier_portal_links: { Args: { _party: string }; Returns: Json };
      supplier_portal_ok: { Args: { _token: string }; Returns: boolean };
      supplier_portal_replace: {
        Args: {
          _expires_at: string;
          _from: string;
          _id: string;
          _snapshot: Json;
          _to: string;
        };
        Returns: Json;
      };
      supplier_portal_reply: {
        Args: { _body: string; _comment: string };
        Returns: string;
      };
      supplier_portal_revoke: {
        Args: { _id: string; _reason?: string };
        Returns: undefined;
      };
      supplier_portal_set_status: {
        Args: { _comment: string; _status: string };
        Returns: undefined;
      };
      supplier_portal_view: { Args: { _token: string }; Returns: Json };
      supplier_profile: { Args: { _party: string }; Returns: Json };
      supplier_request_quote: { Args: { _reservation: string }; Returns: Json };
      supplier_schedules: { Args: { _ids: string[] }; Returns: Json };
      supplier_service_add: {
        Args: { _item: Json; _party: string };
        Returns: string;
      };
      supplier_set_payment_days: {
        Args: { _days: number; _party: string };
        Returns: undefined;
      };
      supplier_wht: { Args: { _party: string }; Returns: Json };
      supplier_wht_period_apply: {
        Args: {
          _from: string;
          _items: Json;
          _key: string;
          _party: string;
          _to: string;
        };
        Returns: Json;
      };
      supplier_wht_period_preview: {
        Args: { _from: string; _party: string; _to: string };
        Returns: Json;
      };
      supplier_wht_quote: {
        Args: { _currency: string; _gross: number; _party: string };
        Returns: Json;
      };
      supplier_wht_settings_save: {
        Args: {
          _apply: boolean;
          _mode: string;
          _party: string;
          _rate: number;
          _vat: boolean;
        };
        Returns: Json;
      };
      transfer_checks: {
        Args: { _q?: string; _status?: string };
        Returns: {
          account_name: string;
          account_number: string;
          amount: number;
          bank_name: string;
          booking_ref: string;
          check_in: string;
          check_out: string;
          cover_path: string;
          currency: string;
          customer_name: string;
          customer_phone: string;
          doc_date: string;
          document_id: string;
          hotel_name: string;
          method: string;
          note: string;
          own: boolean;
          recorded_at: string;
          recorded_by: string;
          ref: string;
          reservation_id: string;
          reversal_ref: string;
          reviewed_at: string;
          reviewed_by: string;
          status: string;
          transfer_ref: string;
        }[];
      };
      transfer_request_batch_create: {
        Args: {
          _currency: string;
          _description?: string;
          _items: Json;
          _party: string;
          _pay_by?: string;
          _payee_account?: string;
          _payee_bank?: string;
          _payee_name?: string;
          _source_account?: string;
          _source_kind?: string;
        };
        Returns: Json;
      };
      transfer_request_batches: { Args: { _ids: string[] }; Returns: Json };
      transfer_request_bookings: {
        Args: { _q?: string };
        Returns: {
          currency: string;
          customer_name: string;
          kind: string;
          ref: string;
          remaining: number;
          reservation_id: string;
          stage: string;
          start_date: string;
          supplier_name: string;
          title: string;
        }[];
      };
      transfer_request_cancel: {
        Args: { _id: string; _reason?: string };
        Returns: undefined;
      };
      transfer_request_cancel_all: {
        Args: { _id: string; _reason?: string };
        Returns: Json;
      };
      transfer_request_create: {
        Args: {
          _amount: number;
          _category?: string;
          _currency?: string;
          _department?: string;
          _description: string;
          _party?: string;
          _payee_account?: string;
          _payee_bank?: string;
          _payee_name?: string;
          _purpose: string;
          _reservation?: string;
          _source_account?: string;
          _source_kind: string;
        };
        Returns: Json;
      };
      transfer_request_decide: {
        Args: {
          _account?: string;
          _approve: boolean;
          _id: string;
          _note?: string;
        };
        Returns: undefined;
      };
      transfer_request_decide_all: {
        Args: {
          _account?: string;
          _approve: boolean;
          _id: string;
          _note?: string;
        };
        Returns: Json;
      };
      transfer_request_deposit_preview: {
        Args: { _amount?: number; _reservation: string };
        Returns: Json;
      };
      transfer_request_execute: {
        Args: {
          _account?: string;
          _doc_date?: string;
          _id: string;
          _key: string;
          _method: string;
          _notes?: string;
          _receipt_path?: string;
          _receiver?: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      transfer_request_pay: {
        Args: {
          _account?: string;
          _doc_date?: string;
          _fee?: number;
          _id: string;
          _key: string;
          _method: string;
          _notes?: string;
          _paid?: number;
          _receipt_path?: string;
          _receiver?: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      transfer_request_pay_all: {
        Args: {
          _account?: string;
          _doc_date?: string;
          _fee?: number;
          _id: string;
          _key: string;
          _method: string;
          _notes?: string;
          _paid?: number;
          _receipts?: Json;
          _receiver?: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      transfer_request_pay_by_set: {
        Args: { _date: string; _id: string };
        Returns: Json;
      };
      transfer_request_refund: {
        Args: {
          _account: string;
          _doc_date?: string;
          _id: string;
          _key: string;
          _method: string;
          _notes?: string;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      transfer_request_refund_in: {
        Args: {
          _account: string;
          _doc_date?: string;
          _id: string;
          _key: string;
          _method: string;
          _notes?: string;
          _received?: number;
          _transfer_ref?: string;
        };
        Returns: Json;
      };
      transfer_request_sources: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_number: string;
          bank_name: string;
          currency: string;
          id: string;
          kind: string;
          name: string;
        }[];
      };
      transfer_request_supplier_preview: {
        Args: { _currency: string; _party: string };
        Returns: Json;
      };
      transfer_request_suppliers: { Args: { _q?: string }; Returns: Json };
      transfer_request_wht_set: {
        Args: { _apply: boolean; _id: string };
        Returns: Json;
      };
      transfer_requests_list: {
        Args: { _q?: string; _scope?: string };
        Returns: {
          amount: number;
          approved_account_id: string;
          approved_account_name: string;
          available: number;
          booking_kind: string;
          booking_ref: string;
          booking_stage: string;
          booking_title: string;
          category: string;
          created_at: string;
          currency: string;
          decided_at: string;
          decided_by_name: string;
          decision_note: string;
          department: string;
          description: string;
          document_ref: string;
          executed_at: string;
          executed_by_name: string;
          id: string;
          mine: boolean;
          paid_from: string;
          party_id: string;
          party_name: string;
          payee_account: string;
          payee_bank: string;
          payee_name: string;
          purpose: string;
          receipt_path: string;
          receiver: string;
          ref: string;
          refund_due: boolean;
          refund_ref: string;
          refunded_at: string;
          requested_by_name: string;
          reservation_id: string;
          source_account_id: string;
          source_account_name: string;
          source_kind: string;
          status: string;
          transfer_ref: string;
        }[];
      };
      transfer_requests_pay_by: { Args: { _ids: string[] }; Returns: Json };
      transfer_requests_wht: { Args: { _ids: string[] }; Returns: Json };
      transfer_verify: {
        Args: { _doc: string; _note?: string; _received: boolean };
        Returns: undefined;
      };
      transport_quick_add: {
        Args: { _contact_name?: string; _name: string; _phone: string };
        Returns: Json;
      };
      trial_balance: {
        Args: { _to: string };
        Returns: {
          account_id: string;
          account_type: Database["public"]["Enums"]["account_type"];
          balance: number;
          code: string;
          credit: number;
          debit: number;
          name: string;
        }[];
      };
      unified_booking_create: { Args: { _payload: Json }; Returns: Json };
      update_price_request_status: {
        Args: {
          _id: string;
          _note: string;
          _status: Database["public"]["Enums"]["price_request_status"];
        };
        Returns: undefined;
      };
      verify_payment: {
        Args: { _payment: string; _reason: string; _verify: boolean };
        Returns: undefined;
      };
      voucher_cancel: {
        Args: { _reason: string; _voucher: string };
        Returns: Json;
      };
      voucher_get: { Args: { _voucher: string }; Returns: Json };
      voucher_issue: {
        Args: {
          _extras?: Json;
          _kind?: string;
          _lang?: string;
          _reservation: string;
          _terms?: Json;
          _whole_trip?: boolean;
        };
        Returns: Json;
      };
      voucher_list: { Args: { _reservation: string }; Returns: Json };
      voucher_log: {
        Args: { _event: string; _voucher: string };
        Returns: undefined;
      };
      voucher_preview: {
        Args: {
          _kind?: string;
          _lang?: string;
          _reservation: string;
          _terms?: Json;
          _whole_trip?: boolean;
        };
        Returns: Json;
      };
      voucher_search: {
        Args: { _from?: string; _q?: string; _status?: string; _to?: string };
        Returns: Json;
      };
      voucher_settings_save: {
        Args: { _default_lang: string; _emergency_phone: string };
        Returns: undefined;
      };
      voucher_terms_save: {
        Args: { _kind: string; _lang: string; _terms: Json };
        Returns: Json;
      };
      voucher_verify: { Args: { _token: string }; Returns: Json };
      web_admin_list: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_admin_list: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_admin_set: {
        Args: { _active: boolean; _email: string; _name: string; _role: string };
        Returns: string;
      };
      web_c_admins_list: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_article_categories_public: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      web_c_article_category_save: {
        Args: { _id: string; _p: Json };
        Returns: string;
      };
      web_c_article_get: { Args: { _id: string }; Returns: Json };
      web_c_article_public: { Args: { _slug: string }; Returns: Json };
      web_c_article_save: { Args: { _id: string; _p: Json }; Returns: string };
      web_c_articles_admin: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_articles_public: { Args: { _category?: string }; Returns: Json };
      web_c_catalog: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_content_save: {
        Args: { _id: string; _kind: string; _p: Json };
        Returns: undefined;
      };
      web_c_hotel_quote: {
        Args: { _check_in: string; _check_out: string; _slug: string };
        Returns: Json;
      };
      web_c_hotel_rooms: { Args: { _slug: string }; Returns: Json };
      web_c_listing_set: {
        Args: { _id: string; _kind: string; _p: Json };
        Returns: string;
      };
      web_c_my_requests: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_offer_price_save: {
        Args: { _offer: string; _prices: Json };
        Returns: number;
      };
      web_c_profile_get: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_profile_save: {
        Args: { p_full_name: string; p_nationality: string; p_phone: string };
        Returns: undefined;
      };
      web_c_rate_rooms_get: { Args: { _rate: string }; Returns: Json };
      web_c_rate_rooms_save: {
        Args: { _items: Json; _rate: string };
        Returns: undefined;
      };
      web_c_request_act: {
        Args: {
          _action: string;
          _id: string;
          _note: string;
          _reservation: string;
        };
        Returns: undefined;
      };
      web_c_request_cancel: {
        Args: { p_reason: string; p_request_id: string };
        Returns: undefined;
      };
      web_c_request_confirm: {
        Args: {
          _customer?: string;
          _due: string;
          _id: string;
          _note: string;
          _pay_way: string;
        };
        Returns: Json;
      };
      web_c_request_submit: { Args: { _r: Json }; Returns: Json };
      web_c_requests_list: { Args: { _status: string }; Returns: Json };
      web_c_review_act: {
        Args: {
          _action: string;
          _listing: string;
          _note?: string;
          _options?: Json;
        };
        Returns: undefined;
      };
      web_c_review_list: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_setting_save: {
        Args: { _key: string; _value: Json };
        Returns: undefined;
      };
      web_c_settings_admin: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_settings_public: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_site_content_save: {
        Args: { _id: string; _kind: string; _p: Json };
        Returns: undefined;
      };
      web_c_site_list: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_site_listing_content_save: {
        Args: { _listing: string; _p: Json };
        Returns: undefined;
      };
      web_c_site_listing_create: {
        Args: { _kind: string; _p: Json };
        Returns: string;
      };
      web_c_site_listing_set: {
        Args: { _id: string; _kind: string; _p: Json };
        Returns: string;
      };
      web_c_site_listing_update: {
        Args: { _listing: string; _p: Json };
        Returns: undefined;
      };
      web_c_site_listings: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_site_me: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_site_pick_list: { Args: Record<PropertyKey, never>; Returns: Json };
      web_c_site_service_save: {
        Args: { _listing: string; _p: Json };
        Returns: undefined;
      };
      web_c_site_submit: { Args: { _listing: string }; Returns: undefined };
      web_catalog: { Args: Record<PropertyKey, never>; Returns: Json };
      web_hotel_quote: {
        Args: { _check_in: string; _check_out: string; _slug: string };
        Returns: Json;
      };
      web_item: { Args: { _kind: string; _slug: string }; Returns: Json };
      web_listing_set: {
        Args: { _id: string; _kind: string; _p: Json };
        Returns: string;
      };
      web_offer_price_save: {
        Args: { _offer: string; _prices: Json };
        Returns: number;
      };
      web_rate_rooms_get: { Args: { _rate: string }; Returns: Json };
      web_rate_rooms_save: {
        Args: { _items: Json; _rate: string };
        Returns: undefined;
      };
      web_request_act: {
        Args: {
          _action: string;
          _id: string;
          _note?: string;
          _reservation?: string;
        };
        Returns: undefined;
      };
      web_request_submit: { Args: { _r: Json }; Returns: Json };
      web_requests_list: { Args: { _status?: string }; Returns: Json };
      web_site_get: { Args: { _hotel: string }; Returns: Json };
      corp_dashboard: { Args: Record<PropertyKey, never>; Returns: Json };
      corp_contacts_get: { Args: Record<PropertyKey, never>; Returns: Json };
      corp_contacts_save: { Args: { _rows: Json }; Returns: Json };
      corp_hotel_search: { Args: { _q: string }; Returns: Json };
      corp_hotel_get: { Args: { _hotel: string }; Returns: Json };
      corp_hotel_save: { Args: { _hotel: string; _p: Json }; Returns: Json };
      corp_publish: { Args: { _hotel: string; _on: boolean }; Returns: Json };
      corp_period_save: { Args: { _hotel: string; _id: string; _p: Json }; Returns: Json };
      corp_period_archive: { Args: { _id: string }; Returns: undefined };
      corp_sheet_save: { Args: { _hotel: string; _rows: Json; _archive: string[] }; Returns: Json };
      corp_settings_get: { Args: Record<PropertyKey, never>; Returns: Json };
      corp_settings_save: { Args: { _p: Json }; Returns: Json };
      corp_preview: { Args: { _hotel: string }; Returns: Json };
      corp_site_catalog: { Args: Record<PropertyKey, never>; Returns: Json };
      corp_site_hotel: { Args: { _slug: string }; Returns: Json };
      web_site_mode_set: {
        Args: { _hotel: string; _mode: string };
        Returns: undefined;
      };
      web_site_room_save: {
        Args: { _hotel: string; _p: Json; _room: string };
        Returns: string;
      };
      web_site_season_save: {
        Args: { _hotel: string; _p: Json; _season: string };
        Returns: Json;
      };
      wht_form41: { Args: { _quarter: number; _year: number }; Returns: Json };
      wht_notice_get: { Args: { _id: string }; Returns: Json };
      wht_notice_issue: {
        Args: {
          _from: string;
          _party: string;
          _reservation: string;
          _scope: string;
          _to: string;
        };
        Returns: Json;
      };
      wht_notice_void: { Args: { _id: string; _reason: string }; Returns: Json };
      wht_offset_record: {
        Args: {
          _amount: number;
          _date: string;
          _key: string;
          _notes: string;
          _period: string;
        };
        Returns: Json;
      };
      wht_remit: {
        Args: {
          _account: string;
          _amount: number;
          _date: string;
          _key: string;
          _method: string;
          _notes: string;
          _quarter: number;
          _transfer_ref: string;
          _year: number;
        };
        Returns: Json;
      };
      year_close: { Args: { _notes?: string; _year: number }; Returns: Json };
      year_close_check: { Args: { _year: number }; Returns: Json };
      year_reopen: {
        Args: { _reason: string; _year: number };
        Returns: undefined;
      };
    };
    Enums: {
      account_type: "asset" | "liability" | "equity" | "revenue" | "expense";
      app_role:
        | "owner"
        | "pricing_manager"
        | "pricing_employee"
        | "sales_manager"
        | "sales_employee"
        | "finance_manager"
        | "finance_employee"
        | "accountant"
        | "reservation_manager"
        | "reservation_employee"
        | "auditor";
      bank_direction: "in" | "out";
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
        | "adjustment";
      change_status: "pending" | "approved" | "rejected";
      client_entry_type:
        "opening" | "deposit" | "booking_charge" | "payment" | "refund" | "adjustment" | "reversal";
      client_type: "corporate" | "individual";
      document_kind: "invoice" | "credit_note";
      expense_status: "submitted" | "approved" | "rejected" | "paid";
      hotel_entry_type: "opening" | "booking_liability" | "payment" | "adjustment" | "reversal";
      journal_status: "draft" | "posted" | "reversed";
      payment_method: "bank_transfer" | "cash";
      payment_record_status: "pending_verification" | "verified" | "rejected";
      payment_status:
        | "unpaid"
        | "partially_paid"
        | "pending_verification"
        | "on_credit"
        | "paid"
        | "overdue"
        | "refunded";
      price_request_status:
        | "draft"
        | "submitted"
        | "under_review"
        | "more_info_required"
        | "price_provided"
        | "approved"
        | "rejected"
        | "expired"
        | "converted";
      pricing_unit: "per_room_night" | "per_person_night" | "per_room_stay";
      rate_status: "draft" | "pending_approval" | "active" | "expired" | "archived";
      record_status: "active" | "inactive" | "archived";
      reservation_status:
        | "not_started"
        | "awaiting_reservation"
        | "contacting_hotel"
        | "awaiting_hotel_response"
        | "confirmed"
        | "unavailable"
        | "alternative_required"
        | "cancelled";
      sales_status:
        | "draft"
        | "submitted"
        | "returned"
        | "finance_review"
        | "approved"
        | "rejected"
        | "cancelled";
      supplier_invoice_status: "matched" | "variance" | "variance_accepted" | "disputed";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      account_type: ["asset", "liability", "equity", "revenue", "expense"],
      app_role: [
        "owner",
        "pricing_manager",
        "pricing_employee",
        "sales_manager",
        "sales_employee",
        "finance_manager",
        "finance_employee",
        "accountant",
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
      change_status: ["pending", "approved", "rejected"],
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
      document_kind: ["invoice", "credit_note"],
      expense_status: ["submitted", "approved", "rejected", "paid"],
      hotel_entry_type: ["opening", "booking_liability", "payment", "adjustment", "reversal"],
      journal_status: ["draft", "posted", "reversed"],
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
      rate_status: ["draft", "pending_approval", "active", "expired", "archived"],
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
      supplier_invoice_status: ["matched", "variance", "variance_accepted", "disputed"],
    },
  },
} as const;
