// GÉNÉRÉ AUTOMATIQUEMENT — NE PAS ÉDITER À LA MAIN.
// Régénérer avec :  npm run db:types
//
// Produit par scripts/gen-types.mjs, qui introspecte directement le
// catalogue Postgres (aucun jeton de compte requis).

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      absences: {
        Row: {
          id: number;
          user_id: string;
          day: string;
          marked_by: string | null;
          created_at: string;
        };
        Insert: {
          user_id: string;
          day: string;
          marked_by?: string | null;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          day?: string;
          marked_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "absences_marked_by_fkey";
            columns: ["marked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "absences_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      app_activity: {
        Row: {
          user_id: string;
          day: string;
          first_seen: string;
          last_seen: string;
        };
        Insert: {
          user_id: string;
          day: string;
          first_seen?: string;
          last_seen?: string;
        };
        Update: {
          user_id?: string;
          day?: string;
          first_seen?: string;
          last_seen?: string;
        };
        Relationships: [
          {
            foreignKeyName: "app_activity_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      article_model_parts: {
        Row: {
          model_id: number;
          part: string;
          rent_price: number;
          position: number;
        };
        Insert: {
          model_id: number;
          part: string;
          rent_price?: number;
          position?: number;
        };
        Update: {
          model_id?: number;
          part?: string;
          rent_price?: number;
          position?: number;
        };
        Relationships: [
          {
            foreignKeyName: "article_model_parts_model_id_fkey";
            columns: ["model_id"];
            isOneToOne: false;
            referencedRelation: "article_models";
            referencedColumns: ["id"];
          },
        ];
      };
      article_models: {
        Row: {
          id: number;
          ref_code: string;
          name_fr: string;
          name_ar: string | null;
          category_id: number;
          color: string | null;
          brand: string | null;
          description: string | null;
          base_price: number;
          photo_path: string | null;
          is_active: boolean;
          created_at: string;
          purchase_price: number;
          purpose: string;
        };
        Insert: {
          ref_code: string;
          name_fr: string;
          name_ar?: string | null;
          category_id: number;
          color?: string | null;
          brand?: string | null;
          description?: string | null;
          base_price?: number;
          photo_path?: string | null;
          is_active?: boolean;
          created_at?: string;
          purchase_price?: number;
          purpose?: string;
        };
        Update: {
          ref_code?: string;
          name_fr?: string;
          name_ar?: string | null;
          category_id?: number;
          color?: string | null;
          brand?: string | null;
          description?: string | null;
          base_price?: number;
          photo_path?: string | null;
          is_active?: boolean;
          created_at?: string;
          purchase_price?: number;
          purpose?: string;
        };
        Relationships: [
          {
            foreignKeyName: "article_models_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      article_units: {
        Row: {
          id: number;
          model_id: number;
          ref_code: string;
          size: string | null;
          length_cm: number | null;
          price_override: number | null;
          purchase_price: number | null;
          purchase_date: string | null;
          condition: string;
          status: string;
          notes: string | null;
          created_at: string;
          status_since: string | null;
          set_ref: string | null;
          part: string | null;
        };
        Insert: {
          model_id: number;
          ref_code: string;
          size?: string | null;
          length_cm?: number | null;
          price_override?: number | null;
          purchase_price?: number | null;
          purchase_date?: string | null;
          condition?: string;
          status?: string;
          notes?: string | null;
          created_at?: string;
          status_since?: string | null;
          set_ref?: string | null;
          part?: string | null;
        };
        Update: {
          model_id?: number;
          ref_code?: string;
          size?: string | null;
          length_cm?: number | null;
          price_override?: number | null;
          purchase_price?: number | null;
          purchase_date?: string | null;
          condition?: string;
          status?: string;
          notes?: string | null;
          created_at?: string;
          status_since?: string | null;
          set_ref?: string | null;
          part?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "article_units_model_id_fkey";
            columns: ["model_id"];
            isOneToOne: false;
            referencedRelation: "article_models";
            referencedColumns: ["id"];
          },
        ];
      };
      categories: {
        Row: {
          id: number;
          slug: string;
          name_fr: string;
          name_ar: string;
          position: number;
        };
        Insert: {
          slug: string;
          name_fr: string;
          name_ar: string;
          position?: number;
        };
        Update: {
          slug?: string;
          name_fr?: string;
          name_ar?: string;
          position?: number;
        };
        Relationships: [];
      };
      ensemble_items: {
        Row: {
          ensemble_id: number;
          unit_id: number;
        };
        Insert: {
          ensemble_id: number;
          unit_id: number;
        };
        Update: {
          ensemble_id?: number;
          unit_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ensemble_items_ensemble_id_fkey";
            columns: ["ensemble_id"];
            isOneToOne: false;
            referencedRelation: "ensembles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ensemble_items_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "article_units";
            referencedColumns: ["id"];
          },
        ];
      };
      ensembles: {
        Row: {
          id: number;
          name: string;
          description: string | null;
          photo_path: string | null;
          package_price: number | null;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          name: string;
          description?: string | null;
          photo_path?: string | null;
          package_price?: number | null;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          name?: string;
          description?: string | null;
          photo_path?: string | null;
          package_price?: number | null;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      event_campaign_recipients: {
        Row: {
          id: number;
          campaign_id: string;
          message_id: string;
          phone: string;
          name: string;
          body: string;
          status: string;
          error: string | null;
          claimed_at: string | null;
          created_at: string;
        };
        Insert: {
          campaign_id: string;
          message_id?: string;
          phone: string;
          name: string;
          body: string;
          status?: string;
          error?: string | null;
          claimed_at?: string | null;
          created_at?: string;
        };
        Update: {
          campaign_id?: string;
          message_id?: string;
          phone?: string;
          name?: string;
          body?: string;
          status?: string;
          error?: string | null;
          claimed_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_campaign_recipients_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "event_campaigns";
            referencedColumns: ["id"];
          },
        ];
      };
      event_campaigns: {
        Row: {
          id: string;
          title: string;
          body: string;
          channel: string;
          status: string;
          created_by: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id: string;
          title: string;
          body: string;
          channel?: string;
          status?: string;
          created_by?: string | null;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          title?: string;
          body?: string;
          channel?: string;
          status?: string;
          created_by?: string | null;
          created_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "event_campaigns_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      expenses: {
        Row: {
          id: number;
          spent_on: string;
          category: string;
          amount: number;
          description: string | null;
          order_id: number | null;
          created_by: string | null;
          created_at: string;
          client_op_id: string | null;
        };
        Insert: {
          spent_on?: string;
          category: string;
          amount: number;
          description?: string | null;
          order_id?: number | null;
          created_by?: string | null;
          created_at?: string;
          client_op_id?: string | null;
        };
        Update: {
          spent_on?: string;
          category?: string;
          amount?: number;
          description?: string | null;
          order_id?: number | null;
          created_by?: string | null;
          created_at?: string;
          client_op_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "expenses_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
        ];
      };
      line_alterations: {
        Row: {
          id: string;
          order_id: number;
          order_line_id: number | null;
          note: string;
          status: string;
          created_at: string;
          created_by: string | null;
          done_at: string | null;
          done_by: string | null;
          printed_at: string | null;
          hidden_at: string | null;
          at_tailor_at: string | null;
        };
        Insert: {
          id?: string;
          order_id: number;
          order_line_id?: number | null;
          note: string;
          status?: string;
          created_at?: string;
          created_by?: string | null;
          done_at?: string | null;
          done_by?: string | null;
          printed_at?: string | null;
          hidden_at?: string | null;
          at_tailor_at?: string | null;
        };
        Update: {
          id?: string;
          order_id?: number;
          order_line_id?: number | null;
          note?: string;
          status?: string;
          created_at?: string;
          created_by?: string | null;
          done_at?: string | null;
          done_by?: string | null;
          printed_at?: string | null;
          hidden_at?: string | null;
          at_tailor_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "line_alterations_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "line_alterations_done_by_fkey";
            columns: ["done_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "line_alterations_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "line_alterations_order_line_id_fkey";
            columns: ["order_line_id"];
            isOneToOne: false;
            referencedRelation: "order_lines";
            referencedColumns: ["id"];
          },
        ];
      };
      message_opt_outs: {
        Row: {
          phone: string;
          created_at: string;
        };
        Insert: {
          phone: string;
          created_at?: string;
        };
        Update: {
          phone?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          id: number;
          recipient_id: string;
          order_id: number | null;
          kind: string;
          title_key: string;
          body_key: string;
          payload: Json;
          dedupe_key: string;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          recipient_id: string;
          order_id?: number | null;
          kind: string;
          title_key: string;
          body_key: string;
          payload?: Json;
          dedupe_key: string;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          recipient_id?: string;
          order_id?: number | null;
          kind?: string;
          title_key?: string;
          body_key?: string;
          payload?: Json;
          dedupe_key?: string;
          read_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_recipient_id_fkey";
            columns: ["recipient_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      order_lines: {
        Row: {
          id: number;
          order_id: number;
          unit_id: number | null;
          external_source: string | null;
          external_label: string | null;
          external_cost: number | null;
          unit_price: number;
          line_note: string | null;
          model_name_snapshot: string | null;
          size_snapshot: string | null;
          rental_range: string | null;
          is_active: boolean;
          line_kind: string;
        };
        Insert: {
          order_id: number;
          unit_id?: number | null;
          external_source?: string | null;
          external_label?: string | null;
          external_cost?: number | null;
          unit_price?: number;
          line_note?: string | null;
          model_name_snapshot?: string | null;
          size_snapshot?: string | null;
          rental_range?: string | null;
          is_active?: boolean;
          line_kind?: string;
        };
        Update: {
          order_id?: number;
          unit_id?: number | null;
          external_source?: string | null;
          external_label?: string | null;
          external_cost?: number | null;
          unit_price?: number;
          line_note?: string | null;
          model_name_snapshot?: string | null;
          size_snapshot?: string | null;
          rental_range?: string | null;
          is_active?: boolean;
          line_kind?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_lines_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_lines_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "article_units";
            referencedColumns: ["id"];
          },
        ];
      };
      order_payments: {
        Row: {
          id: number;
          order_id: number;
          amount: number;
          kind: string;
          paid_on: string;
          created_by: string | null;
          created_at: string;
          client_op_id: string | null;
        };
        Insert: {
          order_id: number;
          amount: number;
          kind: string;
          paid_on?: string;
          created_by?: string | null;
          created_at?: string;
          client_op_id?: string | null;
        };
        Update: {
          order_id?: number;
          amount?: number;
          kind?: string;
          paid_on?: string;
          created_by?: string | null;
          created_at?: string;
          client_op_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_payments_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
        ];
      };
      orders: {
        Row: {
          id: number;
          order_no: string;
          customer_name: string;
          customer_phone: string | null;
          event_date: string;
          pickup_date: string;
          return_due_date: string;
          actual_return_date: string | null;
          subtotal: number;
          discount: number;
          total_price: number;
          amount_paid: number;
          balance: number | null;
          caution_amount: number;
          caution_returned: boolean;
          picked_up: boolean;
          returned: boolean;
          status: string;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          client_op_id: string | null;
          version: number;
          has_rental: boolean;
          returned_by: string | null;
          returned_at: string | null;
          verified: boolean;
          sale_total: number;
          sale_amount_paid: number;
        };
        Insert: {
          order_no?: string;
          customer_name: string;
          customer_phone?: string | null;
          event_date: string;
          pickup_date: string;
          return_due_date: string;
          actual_return_date?: string | null;
          subtotal?: number;
          discount?: number;
          total_price?: number;
          amount_paid?: number;
          caution_amount?: number;
          caution_returned?: boolean;
          picked_up?: boolean;
          returned?: boolean;
          status?: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          client_op_id?: string | null;
          version?: number;
          has_rental?: boolean;
          returned_by?: string | null;
          returned_at?: string | null;
          verified?: boolean;
          sale_total?: number;
          sale_amount_paid?: number;
        };
        Update: {
          order_no?: string;
          customer_name?: string;
          customer_phone?: string | null;
          event_date?: string;
          pickup_date?: string;
          return_due_date?: string;
          actual_return_date?: string | null;
          subtotal?: number;
          discount?: number;
          total_price?: number;
          amount_paid?: number;
          caution_amount?: number;
          caution_returned?: boolean;
          picked_up?: boolean;
          returned?: boolean;
          status?: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          client_op_id?: string | null;
          version?: number;
          has_rental?: boolean;
          returned_by?: string | null;
          returned_at?: string | null;
          verified?: boolean;
          sale_total?: number;
          sale_amount_paid?: number;
        };
        Relationships: [
          {
            foreignKeyName: "orders_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_returned_by_fkey";
            columns: ["returned_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      parked_orders: {
        Row: {
          id: string;
          draft: Json;
          customer_name: string;
          parked_by: string | null;
          parked_by_name: string;
          parked_at: string;
          created_at: string;
          revision: string;
        };
        Insert: {
          id: string;
          draft: Json;
          customer_name: string;
          parked_by?: string | null;
          parked_by_name?: string;
          parked_at?: string;
          created_at?: string;
          revision?: string;
        };
        Update: {
          id?: string;
          draft?: Json;
          customer_name?: string;
          parked_by?: string | null;
          parked_by_name?: string;
          parked_at?: string;
          created_at?: string;
          revision?: string;
        };
        Relationships: [
          {
            foreignKeyName: "parked_orders_parked_by_fkey";
            columns: ["parked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      pay_resets: {
        Row: {
          id: number;
          user_id: string;
          paid_through: string;
          days_count: number;
          paid_by: string | null;
          created_at: string;
          daily_rate: number | null;
          amount: number | null;
          expense_id: number | null;
          monthly_salary: number | null;
          month_days: number | null;
          absences_count: number | null;
          pay_type: string | null;
          presences_count: number | null;
        };
        Insert: {
          user_id: string;
          paid_through: string;
          days_count: number;
          paid_by?: string | null;
          created_at?: string;
          daily_rate?: number | null;
          amount?: number | null;
          expense_id?: number | null;
          monthly_salary?: number | null;
          month_days?: number | null;
          absences_count?: number | null;
          pay_type?: string | null;
          presences_count?: number | null;
        };
        Update: {
          user_id?: string;
          paid_through?: string;
          days_count?: number;
          paid_by?: string | null;
          created_at?: string;
          daily_rate?: number | null;
          amount?: number | null;
          expense_id?: number | null;
          monthly_salary?: number | null;
          month_days?: number | null;
          absences_count?: number | null;
          pay_type?: string | null;
          presences_count?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "pay_resets_expense_id_fkey";
            columns: ["expense_id"];
            isOneToOne: false;
            referencedRelation: "expenses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pay_resets_paid_by_fkey";
            columns: ["paid_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pay_resets_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      presences: {
        Row: {
          id: number;
          user_id: string;
          day: string;
          marked_by: string | null;
          created_at: string;
        };
        Insert: {
          user_id: string;
          day: string;
          marked_by?: string | null;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          day?: string;
          marked_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "presences_marked_by_fkey";
            columns: ["marked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "presences_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          id: string;
          full_name: string;
          role: string;
          is_active: boolean;
          created_at: string;
          email: string | null;
          notify_new_order: boolean;
          notify_daily: boolean;
          email_locale: string;
          work_start_date: string | null;
          pay_type: string;
          daily_rate: number | null;
          notify_alteration: boolean;
          removed_at: string | null;
        };
        Insert: {
          id: string;
          full_name: string;
          role?: string;
          is_active?: boolean;
          created_at?: string;
          email?: string | null;
          notify_new_order?: boolean;
          notify_daily?: boolean;
          email_locale?: string;
          work_start_date?: string | null;
          pay_type?: string;
          daily_rate?: number | null;
          notify_alteration?: boolean;
          removed_at?: string | null;
        };
        Update: {
          id?: string;
          full_name?: string;
          role?: string;
          is_active?: boolean;
          created_at?: string;
          email?: string | null;
          notify_new_order?: boolean;
          notify_daily?: boolean;
          email_locale?: string;
          work_start_date?: string | null;
          pay_type?: string;
          daily_rate?: number | null;
          notify_alteration?: boolean;
          removed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_id_fkey";
            columns: ["id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          id: number;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          locale: string;
          user_agent: string | null;
          last_seen_at: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          locale?: string;
          user_agent?: string | null;
          last_seen_at?: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          endpoint?: string;
          p256dh?: string;
          auth?: string;
          locale?: string;
          user_agent?: string | null;
          last_seen_at?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      settings: {
        Row: {
          id: boolean;
          days_before_event: number;
          days_after_event: number;
          cleaning_buffer_days: number;
          updated_at: string;
          shop_address: string | null;
          shop_phone: string | null;
          rental_terms_fr: string | null;
          rental_terms_ar: string | null;
          customer_message: string | null;
          notification_rules: Json;
          email_texts: Json;
        };
        Insert: {
          id?: boolean;
          days_before_event?: number;
          days_after_event?: number;
          cleaning_buffer_days?: number;
          updated_at?: string;
          shop_address?: string | null;
          shop_phone?: string | null;
          rental_terms_fr?: string | null;
          rental_terms_ar?: string | null;
          customer_message?: string | null;
          notification_rules?: Json;
          email_texts?: Json;
        };
        Update: {
          id?: boolean;
          days_before_event?: number;
          days_after_event?: number;
          cleaning_buffer_days?: number;
          updated_at?: string;
          shop_address?: string | null;
          shop_phone?: string | null;
          rental_terms_fr?: string | null;
          rental_terms_ar?: string | null;
          customer_message?: string | null;
          notification_rules?: Json;
          email_texts?: Json;
        };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      add_order_payment: {
        Args: {
          p_order_id: number;
          p_amount: number;
          p_client_op_id?: string;
          p_sale_amount?: number;
        };
        Returns: number;
      };
      claim_event_batch: {
        Args: {
          p_campaign: string;
          p_limit: number;
          p_daily_cap: number;
        };
        Returns: { message_id: string; phone: string; body: string }[];
      };
      create_order: {
        Args: {
          p_customer_name: string;
          p_customer_phone: string;
          p_event_date: string;
          p_pickup_date?: string;
          p_return_due_date?: string;
          p_discount?: number;
          p_amount_paid?: number;
          p_caution_amount?: number;
          p_notes?: string;
          p_lines?: Json;
          p_sale_amount_paid?: number;
        };
        Returns: number;
      };
      create_order_once: {
        Args: {
          p_client_op_id: string;
          p_customer_name: string;
          p_customer_phone: string;
          p_event_date: string;
          p_pickup_date?: string;
          p_return_due_date?: string;
          p_discount?: number;
          p_amount_paid?: number;
          p_caution_amount?: number;
          p_notes?: string;
          p_lines?: Json;
          p_sale_amount_paid?: number;
        };
        Returns: number;
      };
      customer_suggestions: {
        Args: Record<PropertyKey, never>;
        Returns: { name: string; phone: string; orders: number }[];
      };
      dashboard_stats: {
        Args: {
          p_today?: string;
        };
        Returns: Json;
      };
      delete_event_campaigns: {
        Args: {
          p_ids: string[];
        };
        Returns: number;
      };
      event_recipients: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      list_alterations: {
        Args: {
          p_status?: string;
          p_id?: string;
          p_done_since?: string;
        };
        Returns: { id: string; status: string; note: string; created_at: string; done_at: string; printed_at: string; done_by_name: string; done_by_me: boolean; order_id: number; order_no: string; order_status: string; customer_name: string; event_date: string; pickup_date: string; model_name: string; ref_code: string; size: string; piece_kind: string; at_tailor_at: string }[];
      };
      mark_absent: {
        Args: {
          p_day: string;
        };
        Returns: string;
      };
      mark_altered: {
        Args: {
          p_id: string;
        };
        Returns: { already_done: boolean; order_id: number; order_no: string; customer_name: string; event_date: string; note: string; model_name: string; ref_code: string; size: string; done_at: string }[];
      };
      mark_present: {
        Args: {
          p_day: string;
        };
        Returns: string;
      };
      order_item_suggestions: {
        Args: Record<PropertyKey, never>;
        Returns: { label: string; uses: number; slot: number }[];
      };
      pay_worker: {
        Args: {
          p_user: string;
          p_daily_rate: number;
          p_description: string;
        };
        Returns: { days: number; absences: number; amount: number }[];
      };
      record_event_sends: {
        Args: {
          p_campaign: string;
          p_results: Json;
        };
        Returns: undefined;
      };
      retry_event_failures: {
        Args: {
          p_campaign: string;
        };
        Returns: number;
      };
      save_ensemble: {
        Args: {
          p_id?: number;
          p_name?: string;
          p_description?: string;
          p_package_price?: number;
          p_unit_ids?: number[];
        };
        Returns: number;
      };
      set_event_campaign_paused: {
        Args: {
          p_campaign: string;
          p_paused: boolean;
        };
        Returns: undefined;
      };
      set_message_opt_out: {
        Args: {
          p_phone: string;
          p_out: boolean;
        };
        Returns: undefined;
      };
      set_order_cancelled: {
        Args: {
          p_order_id: number;
          p_cancelled: boolean;
        };
        Returns: string;
      };
      set_own_full_name: {
        Args: {
          p_name: string;
        };
        Returns: undefined;
      };
      set_pressing: {
        Args: {
          p_unit_ids: number[];
          p_in: boolean;
          p_cost?: number;
        };
        Returns: number;
      };
      start_event_campaign: {
        Args: {
          p_id: string;
          p_title: string;
          p_body: string;
          p_phones: string[];
        };
        Returns: string;
      };
      touch_activity: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      undo_altered: {
        Args: {
          p_id: string;
        };
        Returns: number;
      };
      unit_bookings: {
        Args: {
          p_today: string;
        };
        Returns: { unit_id: number; order_id: number; order_no: string; customer_name: string; pickup_date: string; return_due_date: string; picked_up: boolean; late: boolean }[];
      };
      unmark_absent: {
        Args: {
          p_day: string;
        };
        Returns: string;
      };
      unmark_present: {
        Args: {
          p_day: string;
        };
        Returns: string;
      };
      update_order: {
        Args: {
          p_order_id: number;
          p_customer_name: string;
          p_customer_phone: string;
          p_event_date: string;
          p_pickup_date: string;
          p_return_due_date: string;
          p_amount_paid?: number;
          p_caution_amount?: number;
          p_notes?: string;
          p_picked_up?: boolean;
          p_returned?: boolean;
          p_lines?: Json;
          p_sale_amount_paid?: number;
        };
        Returns: number;
      };
      update_order_checked: {
        Args: {
          p_expected_version: number;
          p_order_id: number;
          p_customer_name: string;
          p_customer_phone: string;
          p_event_date: string;
          p_pickup_date: string;
          p_return_due_date: string;
          p_amount_paid?: number;
          p_caution_amount?: number;
          p_notes?: string;
          p_picked_up?: boolean;
          p_returned?: boolean;
          p_lines?: Json;
          p_sale_amount_paid?: number;
        };
        Returns: number;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

type PublicSchema = Database['public'];

export type Tables<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Row'];
export type TablesInsert<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Insert'];
export type TablesUpdate<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Update'];
