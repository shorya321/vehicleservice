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
    PostgrestVersion: "12.2.3 (519615d)"
  }
  public: {
    Tables: {
      account_deletion_requests: {
        Row: {
          admin_notes: string | null
          created_at: string | null
          id: string
          processed_at: string | null
          processed_by: string | null
          reason: string | null
          requested_at: string | null
          status: string | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          admin_notes?: string | null
          created_at?: string | null
          id?: string
          processed_at?: string | null
          processed_by?: string | null
          reason?: string | null
          requested_at?: string | null
          status?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          admin_notes?: string | null
          created_at?: string | null
          id?: string
          processed_at?: string | null
          processed_by?: string | null
          reason?: string | null
          requested_at?: string | null
          status?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_deletion_requests_processed_by_fkey"
            columns: ["processed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_deletion_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      addons: {
        Row: {
          category: string
          child_age_max: number | null
          child_age_min: number | null
          created_at: string | null
          description: string | null
          display_order: number | null
          icon: string
          id: string
          is_active: boolean | null
          max_quantity: number | null
          name: string
          price: number
          pricing_type: string
          requires_child_age: boolean
          updated_at: string | null
        }
        Insert: {
          category: string
          child_age_max?: number | null
          child_age_min?: number | null
          created_at?: string | null
          description?: string | null
          display_order?: number | null
          icon: string
          id?: string
          is_active?: boolean | null
          max_quantity?: number | null
          name: string
          price?: number
          pricing_type?: string
          requires_child_age?: boolean
          updated_at?: string | null
        }
        Update: {
          category?: string
          child_age_max?: number | null
          child_age_min?: number | null
          created_at?: string | null
          description?: string | null
          display_order?: number | null
          icon?: string
          id?: string
          is_active?: boolean | null
          max_quantity?: number | null
          name?: string
          price?: number
          pricing_type?: string
          requires_child_age?: boolean
          updated_at?: string | null
        }
        Relationships: []
      }
      admin_wallet_audit_log: {
        Row: {
          action_type: string
          admin_user_id: string | null
          amount: number | null
          business_account_id: string
          created_at: string | null
          currency: string | null
          id: string
          metadata: Json | null
          new_balance: number | null
          previous_balance: number | null
          reason: string
        }
        Insert: {
          action_type: string
          admin_user_id?: string | null
          amount?: number | null
          business_account_id: string
          created_at?: string | null
          currency?: string | null
          id?: string
          metadata?: Json | null
          new_balance?: number | null
          previous_balance?: number | null
          reason: string
        }
        Update: {
          action_type?: string
          admin_user_id?: string | null
          amount?: number | null
          business_account_id?: string
          created_at?: string | null
          currency?: string | null
          id?: string
          metadata?: Json | null
          new_balance?: number | null
          previous_balance?: number | null
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_wallet_audit_log_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_categories: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          image_url: string | null
          image_alt: string | null
          is_active: boolean | null
          name: string
          slug: string
          sort_order: number | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          image_url?: string | null
          image_alt?: string | null
          is_active?: boolean | null
          name: string
          slug: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          image_url?: string | null
          image_alt?: string | null
          is_active?: boolean | null
          name?: string
          slug?: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      blog_post_images: {
        Row: {
          alt_text: string | null
          caption: string | null
          created_at: string | null
          id: string
          image_url: string
          post_id: string
          sort_order: number | null
        }
        Insert: {
          alt_text?: string | null
          caption?: string | null
          created_at?: string | null
          id?: string
          image_url: string
          post_id: string
          sort_order?: number | null
        }
        Update: {
          alt_text?: string | null
          caption?: string | null
          created_at?: string | null
          id?: string
          image_url?: string
          post_id?: string
          sort_order?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "blog_post_images_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_post_tags: {
        Row: {
          post_id: string
          tag_id: string
        }
        Insert: {
          post_id: string
          tag_id: string
        }
        Update: {
          post_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "blog_post_tags_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_post_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "blog_tags"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_posts: {
        Row: {
          author_id: string | null
          category_id: string | null
          content: string | null
          created_at: string | null
          excerpt: string | null
          faqs: Json
          featured_image_url: string | null
          featured_image_alt: string | null
          id: string
          is_featured: boolean | null
          meta_description: string | null
          meta_keywords: string | null
          meta_title: string | null
          published_at: string | null
          reading_time_minutes: number | null
          sections: Json
          slug: string
          status: Database["public"]["Enums"]["blog_post_status"] | null
          title: string
          updated_at: string | null
          view_count: number | null
        }
        Insert: {
          author_id?: string | null
          category_id?: string | null
          content?: string | null
          created_at?: string | null
          excerpt?: string | null
          faqs?: Json
          featured_image_url?: string | null
          featured_image_alt?: string | null
          id?: string
          is_featured?: boolean | null
          meta_description?: string | null
          meta_keywords?: string | null
          meta_title?: string | null
          published_at?: string | null
          reading_time_minutes?: number | null
          sections?: Json
          slug: string
          status?: Database["public"]["Enums"]["blog_post_status"] | null
          title: string
          updated_at?: string | null
          view_count?: number | null
        }
        Update: {
          author_id?: string | null
          category_id?: string | null
          content?: string | null
          created_at?: string | null
          excerpt?: string | null
          faqs?: Json
          featured_image_url?: string | null
          featured_image_alt?: string | null
          id?: string
          is_featured?: boolean | null
          meta_description?: string | null
          meta_keywords?: string | null
          meta_title?: string | null
          published_at?: string | null
          reading_time_minutes?: number | null
          sections?: Json
          slug?: string
          status?: Database["public"]["Enums"]["blog_post_status"] | null
          title?: string
          updated_at?: string | null
          view_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "blog_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_posts_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "blog_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_tags: {
        Row: {
          created_at: string | null
          id: string
          name: string
          slug: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          name: string
          slug: string
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string
          slug?: string
        }
        Relationships: []
      }
      booking_amenities: {
        Row: {
          addon_id: string | null
          amenity_type: string
          booking_id: string | null
          child_ages: number[] | null
          created_at: string | null
          id: string
          price: number
          quantity: number | null
        }
        Insert: {
          addon_id?: string | null
          amenity_type: string
          booking_id?: string | null
          child_ages?: number[] | null
          created_at?: string | null
          id?: string
          price: number
          quantity?: number | null
        }
        Update: {
          addon_id?: string | null
          amenity_type?: string
          booking_id?: string | null
          child_ages?: number[] | null
          created_at?: string | null
          id?: string
          price?: number
          quantity?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_amenities_addon_id_fkey"
            columns: ["addon_id"]
            isOneToOne: false
            referencedRelation: "addons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_amenities_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_assignments: {
        Row: {
          accepted_at: string | null
          assigned_at: string
          assigned_by: string | null
          auto_completed_at: string | null
          booking_id: string | null
          business_booking_id: string | null
          cancellation_reason: string | null
          cancelled_at: string | null
          completed_at: string | null
          created_at: string | null
          driver_id: string | null
          estimated_duration_hours: number | null
          id: string
          notes: string | null
          rejected_at: string | null
          rejection_reason: string | null
          status: string
          updated_at: string | null
          vehicle_id: string | null
          vendor_id: string
        }
        Insert: {
          accepted_at?: string | null
          assigned_at?: string
          assigned_by?: string | null
          auto_completed_at?: string | null
          booking_id?: string | null
          business_booking_id?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          completed_at?: string | null
          created_at?: string | null
          driver_id?: string | null
          estimated_duration_hours?: number | null
          id?: string
          notes?: string | null
          rejected_at?: string | null
          rejection_reason?: string | null
          status?: string
          updated_at?: string | null
          vehicle_id?: string | null
          vendor_id: string
        }
        Update: {
          accepted_at?: string | null
          assigned_at?: string
          assigned_by?: string | null
          auto_completed_at?: string | null
          booking_id?: string | null
          business_booking_id?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          completed_at?: string | null
          created_at?: string | null
          driver_id?: string | null
          estimated_duration_hours?: number | null
          id?: string
          notes?: string | null
          rejected_at?: string | null
          rejection_reason?: string | null
          status?: string
          updated_at?: string | null
          vehicle_id?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_assignments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_assignments_business_booking_id_fkey"
            columns: ["business_booking_id"]
            isOneToOne: false
            referencedRelation: "business_bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_assignments_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "vendor_drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_assignments_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_assignments_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_datetime_modifications: {
        Row: {
          booking_id: string
          created_at: string | null
          id: string
          modification_reason: string | null
          modified_by_user_id: string | null
          new_datetime: string
          previous_datetime: string
        }
        Insert: {
          booking_id: string
          created_at?: string | null
          id?: string
          modification_reason?: string | null
          modified_by_user_id?: string | null
          new_datetime: string
          previous_datetime: string
        }
        Update: {
          booking_id?: string
          created_at?: string | null
          id?: string
          modification_reason?: string | null
          modified_by_user_id?: string | null
          new_datetime?: string
          previous_datetime?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_datetime_modifications_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "business_bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_automation_settings: {
        Row: {
          expire_unpaid_enabled: boolean
          expire_unpaid_minutes: number
          id: string
          last_run_at: string | null
          last_run_expired: number | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          expire_unpaid_enabled?: boolean
          expire_unpaid_minutes?: number
          id?: string
          last_run_at?: string | null
          last_run_expired?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          expire_unpaid_enabled?: boolean
          expire_unpaid_minutes?: number
          id?: string
          last_run_at?: string | null
          last_run_expired?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      booking_groups: {
        Row: {
          booking_status: string
          created_at: string
          currency: string
          customer_id: string | null
          discount_amount: number
          discount_percent: number
          group_number: string
          guest_email: string | null
          payment_expired_at: string | null
          id: string
          leg_count: number
          paid_at: string | null
          payment_method_details: Json | null
          payment_status: string
          price_signature: string | null
          price_signature_nonce: string | null
          price_signature_timestamp: number | null
          stripe_charge_id: string | null
          stripe_payment_intent_id: string | null
          subtotal: number
          total_price: number
          trip_type: string
          updated_at: string
          vehicle_type_id: string
        }
        Insert: {
          booking_status?: string
          created_at?: string
          currency?: string
          customer_id?: string | null
          discount_amount?: number
          discount_percent?: number
          group_number: string
          guest_email?: string | null
          payment_expired_at?: string | null
          id?: string
          leg_count: number
          paid_at?: string | null
          payment_method_details?: Json | null
          payment_status?: string
          price_signature?: string | null
          price_signature_nonce?: string | null
          price_signature_timestamp?: number | null
          stripe_charge_id?: string | null
          stripe_payment_intent_id?: string | null
          subtotal: number
          total_price: number
          trip_type: string
          updated_at?: string
          vehicle_type_id: string
        }
        Update: {
          booking_status?: string
          created_at?: string
          currency?: string
          customer_id?: string | null
          discount_amount?: number
          discount_percent?: number
          group_number?: string
          guest_email?: string | null
          payment_expired_at?: string | null
          id?: string
          leg_count?: number
          paid_at?: string | null
          payment_method_details?: Json | null
          payment_status?: string
          price_signature?: string | null
          price_signature_nonce?: string | null
          price_signature_timestamp?: number | null
          stripe_charge_id?: string | null
          stripe_payment_intent_id?: string | null
          subtotal?: number
          total_price?: number
          trip_type?: string
          updated_at?: string
          vehicle_type_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_groups_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_groups_vehicle_type_id_fkey"
            columns: ["vehicle_type_id"]
            isOneToOne: false
            referencedRelation: "vehicle_types"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_passengers: {
        Row: {
          booking_id: string | null
          created_at: string | null
          email: string | null
          first_name: string
          id: string
          is_primary: boolean | null
          last_name: string
          phone: string | null
        }
        Insert: {
          booking_id?: string | null
          created_at?: string | null
          email?: string | null
          first_name: string
          id?: string
          is_primary?: boolean | null
          last_name: string
          phone?: string | null
        }
        Update: {
          booking_id?: string | null
          created_at?: string | null
          email?: string | null
          first_name?: string
          id?: string
          is_primary?: boolean | null
          last_name?: string
          phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_passengers_booking_id_fkey"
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
          amenities_price: number | null
          base_price: number
          booking_number: string
          booking_status: string
          cancellation_reason: string | null
          cancelled_at: string | null
          children: number
          created_at: string | null
          currency: string | null
          customer_id: string | null
          customer_notes: string | null
          dropoff_address: string
          flight_number: string | null
          from_location_id: string | null
          from_zone_id: string | null
          guest_email: string | null
          payment_expired_at: string | null
          id: string
          infants: number
          luggage_count: number | null
          paid_at: string | null
          passenger_count: number
          payment_error: string | null
          payment_method_details: Json | null
          payment_status: string | null
          pickup_address: string
          pickup_datetime: string
          price_signature: string | null
          price_signature_nonce: string | null
          price_signature_timestamp: number | null
          stripe_charge_id: string | null
          stripe_payment_intent_id: string | null
          to_location_id: string | null
          to_zone_id: string | null
          total_price: number
          trip_number: string
          updated_at: string | null
          vehicle_type_id: string
          booking_group_id: string | null
          discount_amount: number
          duration_hours: number | null
          extra_hour_price: number | null
          hourly_package: string | null
          included_km: number | null
          leg_index: number | null
          refund_due: number | null
          trip_type: string
        }
        Insert: {
          adults?: number
          amenities_price?: number | null
          base_price: number
          booking_number: string
          booking_status?: string
          cancellation_reason?: string | null
          cancelled_at?: string | null
          children?: number
          created_at?: string | null
          currency?: string | null
          customer_id?: string | null
          customer_notes?: string | null
          dropoff_address: string
          flight_number?: string | null
          from_location_id?: string | null
          from_zone_id?: string | null
          guest_email?: string | null
          payment_expired_at?: string | null
          id?: string
          infants?: number
          luggage_count?: number | null
          paid_at?: string | null
          passenger_count?: number
          payment_error?: string | null
          payment_method_details?: Json | null
          payment_status?: string | null
          pickup_address: string
          pickup_datetime: string
          price_signature?: string | null
          price_signature_nonce?: string | null
          price_signature_timestamp?: number | null
          stripe_charge_id?: string | null
          stripe_payment_intent_id?: string | null
          to_location_id?: string | null
          to_zone_id?: string | null
          total_price: number
          trip_number: string
          updated_at?: string | null
          vehicle_type_id: string
          booking_group_id?: string | null
          discount_amount?: number
          duration_hours?: number | null
          extra_hour_price?: number | null
          hourly_package?: string | null
          included_km?: number | null
          leg_index?: number | null
          refund_due?: number | null
          trip_type?: string
        }
        Update: {
          amenities_price?: number | null
          adults?: number
          base_price?: number
          booking_number?: string
          booking_status?: string
          cancellation_reason?: string | null
          cancelled_at?: string | null
          children?: number
          created_at?: string | null
          currency?: string | null
          customer_id?: string | null
          customer_notes?: string | null
          dropoff_address?: string
          flight_number?: string | null
          from_location_id?: string | null
          from_zone_id?: string | null
          guest_email?: string | null
          payment_expired_at?: string | null
          id?: string
          infants?: number
          luggage_count?: number | null
          paid_at?: string | null
          passenger_count?: number
          payment_error?: string | null
          payment_method_details?: Json | null
          payment_status?: string | null
          pickup_address?: string
          pickup_datetime?: string
          price_signature?: string | null
          price_signature_nonce?: string | null
          price_signature_timestamp?: number | null
          stripe_charge_id?: string | null
          stripe_payment_intent_id?: string | null
          to_location_id?: string | null
          to_zone_id?: string | null
          total_price?: number
          trip_number?: string
          updated_at?: string | null
          vehicle_type_id?: string
          booking_group_id?: string | null
          discount_amount?: number
          duration_hours?: number | null
          extra_hour_price?: number | null
          hourly_package?: string | null
          included_km?: number | null
          leg_index?: number | null
          refund_due?: number | null
          trip_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_booking_group_id_fkey"
            columns: ["booking_group_id"]
            isOneToOne: false
            referencedRelation: "booking_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_from_zone_id_fkey"
            columns: ["from_zone_id"]
            isOneToOne: false
            referencedRelation: "zones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_to_zone_id_fkey"
            columns: ["to_zone_id"]
            isOneToOne: false
            referencedRelation: "zones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_vehicle_type_id_fkey"
            columns: ["vehicle_type_id"]
            isOneToOne: false
            referencedRelation: "vehicle_types"
            referencedColumns: ["id"]
          },
        ]
      }
      business_accounts: {
        Row: {
          address: string | null
          brand_name: string | null
          business_email: string
          business_name: string
          business_phone: string | null
          city: string | null
          contact_person_name: string | null
          country_code: string | null
          created_at: string
          currency: string
          custom_domain: string | null
          custom_domain_verified: boolean | null
          custom_domain_verified_at: string | null
          domain_verification_token: string | null
          id: string
          last_low_balance_alert_at: string | null
          last_monthly_statement_at: string | null
          favicon_url: string | null
          logo_url: string | null
          max_daily_spend: number | null
          max_monthly_spend: number | null
          max_transaction_amount: number | null
          notification_preferences: Json | null
          payment_element_enabled: boolean | null
          preferred_currency: string | null
          quotation_number_prefix: string
          save_payment_methods: boolean | null
          spending_limits_enabled: boolean | null
          status: string
          stripe_customer_id: string | null
          subdomain: string
          theme_config: Json | null
          updated_at: string
          wallet_balance: number
          wallet_frozen: boolean | null
          wallet_frozen_at: string | null
          wallet_frozen_by: string | null
          wallet_frozen_reason: string | null
        }
        Insert: {
          address?: string | null
          brand_name?: string | null
          business_email: string
          business_name: string
          business_phone?: string | null
          city?: string | null
          contact_person_name?: string | null
          country_code?: string | null
          created_at?: string
          currency?: string
          custom_domain?: string | null
          custom_domain_verified?: boolean | null
          custom_domain_verified_at?: string | null
          domain_verification_token?: string | null
          id?: string
          last_low_balance_alert_at?: string | null
          last_monthly_statement_at?: string | null
          favicon_url?: string | null
          logo_url?: string | null
          max_daily_spend?: number | null
          max_monthly_spend?: number | null
          max_transaction_amount?: number | null
          notification_preferences?: Json | null
          payment_element_enabled?: boolean | null
          preferred_currency?: string | null
          quotation_number_prefix?: string
          save_payment_methods?: boolean | null
          spending_limits_enabled?: boolean | null
          status?: string
          stripe_customer_id?: string | null
          subdomain: string
          theme_config?: Json | null
          updated_at?: string
          wallet_balance?: number
          wallet_frozen?: boolean | null
          wallet_frozen_at?: string | null
          wallet_frozen_by?: string | null
          wallet_frozen_reason?: string | null
        }
        Update: {
          address?: string | null
          brand_name?: string | null
          business_email?: string
          business_name?: string
          business_phone?: string | null
          city?: string | null
          contact_person_name?: string | null
          country_code?: string | null
          created_at?: string
          currency?: string
          custom_domain?: string | null
          custom_domain_verified?: boolean | null
          custom_domain_verified_at?: string | null
          domain_verification_token?: string | null
          id?: string
          last_low_balance_alert_at?: string | null
          last_monthly_statement_at?: string | null
          favicon_url?: string | null
          logo_url?: string | null
          max_daily_spend?: number | null
          max_monthly_spend?: number | null
          max_transaction_amount?: number | null
          notification_preferences?: Json | null
          payment_element_enabled?: boolean | null
          preferred_currency?: string | null
          quotation_number_prefix?: string
          save_payment_methods?: boolean | null
          spending_limits_enabled?: boolean | null
          status?: string
          stripe_customer_id?: string | null
          subdomain?: string
          theme_config?: Json | null
          updated_at?: string
          wallet_balance?: number
          wallet_frozen?: boolean | null
          wallet_frozen_at?: string | null
          wallet_frozen_by?: string | null
          wallet_frozen_reason?: string | null
        }
        Relationships: []
      }
      business_activity_logs: {
        Row: {
          action: string
          actor_auth_user_id: string | null
          actor_business_user_id: string | null
          actor_email: string | null
          actor_name: string
          actor_role: string | null
          actor_type: string
          amount: number | null
          business_account_id: string
          category: string
          changes: Json | null
          created_at: string
          currency: string | null
          entity_id: string | null
          entity_label: string | null
          entity_type: string | null
          id: string
          ip_address: unknown | null
          metadata: Json
          request_id: string | null
          severity: string
          user_agent: string | null
        }
        Insert: {
          action: string
          actor_auth_user_id?: string | null
          actor_business_user_id?: string | null
          actor_email?: string | null
          actor_name: string
          actor_role?: string | null
          actor_type: string
          amount?: number | null
          business_account_id: string
          category: string
          changes?: Json | null
          created_at?: string
          currency?: string | null
          entity_id?: string | null
          entity_label?: string | null
          entity_type?: string | null
          id?: string
          ip_address?: unknown | null
          metadata?: Json
          request_id?: string | null
          severity?: string
          user_agent?: string | null
        }
        Update: {
          action?: string
          actor_auth_user_id?: string | null
          actor_business_user_id?: string | null
          actor_email?: string | null
          actor_name?: string
          actor_role?: string | null
          actor_type?: string
          amount?: number | null
          business_account_id?: string
          category?: string
          changes?: Json | null
          created_at?: string
          currency?: string | null
          entity_id?: string | null
          entity_label?: string | null
          entity_type?: string | null
          id?: string
          ip_address?: unknown | null
          metadata?: Json
          request_id?: string | null
          severity?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_activity_logs_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      business_booking_groups: {
        Row: {
          booking_status: string
          business_account_id: string
          created_at: string
          created_by_user_id: string | null
          currency: string
          discount_amount: number
          discount_percent: number
          group_number: string
          id: string
          leg_count: number
          paid_at: string
          payment_status: string
          price_signature: string | null
          price_signature_nonce: string | null
          price_signature_timestamp: number | null
          subtotal: number
          total_price: number
          trip_type: string
          updated_at: string
          vehicle_type_id: string
        }
        Insert: {
          booking_status?: string
          business_account_id: string
          created_at?: string
          created_by_user_id?: string | null
          currency?: string
          discount_amount?: number
          discount_percent?: number
          group_number?: string
          id?: string
          leg_count: number
          paid_at?: string
          payment_status?: string
          price_signature?: string | null
          price_signature_nonce?: string | null
          price_signature_timestamp?: number | null
          subtotal: number
          total_price: number
          trip_type: string
          updated_at?: string
          vehicle_type_id: string
        }
        Update: {
          booking_status?: string
          business_account_id?: string
          created_at?: string
          created_by_user_id?: string | null
          currency?: string
          discount_amount?: number
          discount_percent?: number
          group_number?: string
          id?: string
          leg_count?: number
          paid_at?: string
          payment_status?: string
          price_signature?: string | null
          price_signature_nonce?: string | null
          price_signature_timestamp?: number | null
          subtotal?: number
          total_price?: number
          trip_type?: string
          updated_at?: string
          vehicle_type_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_booking_groups_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_booking_groups_created_by_user_id_fkey"
            columns: ["created_by_user_id"]
            isOneToOne: false
            referencedRelation: "business_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_booking_groups_vehicle_type_id_fkey"
            columns: ["vehicle_type_id"]
            isOneToOne: false
            referencedRelation: "vehicle_types"
            referencedColumns: ["id"]
          },
        ]
      }
      business_booking_number_counters: {
        Row: {
          day: string
          last_value: number
        }
        Insert: {
          day: string
          last_value: number
        }
        Update: {
          day?: string
          last_value?: number
        }
        Relationships: []
      }
      business_booking_addons: {
        Row: {
          addon_id: string
          business_booking_id: string
          child_ages: number[] | null
          created_at: string | null
          id: string
          quantity: number
          total_price: number
          unit_price: number
        }
        Insert: {
          addon_id: string
          business_booking_id: string
          child_ages?: number[] | null
          created_at?: string | null
          id?: string
          quantity?: number
          total_price: number
          unit_price: number
        }
        Update: {
          addon_id?: string
          business_booking_id?: string
          child_ages?: number[] | null
          created_at?: string | null
          id?: string
          quantity?: number
          total_price?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "business_booking_addons_addon_id_fkey"
            columns: ["addon_id"]
            isOneToOne: false
            referencedRelation: "addons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_booking_addons_business_booking_id_fkey"
            columns: ["business_booking_id"]
            isOneToOne: false
            referencedRelation: "business_bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      business_bookings: {
        Row: {
          booking_group_id: string | null
          discount_amount: number
          duration_hours: number | null
          extra_hour_price: number | null
          hourly_package: string | null
          included_km: number | null
          leg_index: number | null
          refund_due: number | null
          trip_type: string
          adults: number
          applied_multiplier: number | null
          base_price: number
          booking_number: string
          booking_status: string
          business_account_id: string
          cancellation_reason: string | null
          cancelled_at: string | null
          children: number
          created_at: string
          created_by_user_id: string | null
          customer_email: string
          customer_name: string
          customer_notes: string | null
          customer_phone: string
          dropoff_address: string
          from_location_id: string
          id: string
          infants: number
          passenger_count: number
          payment_status: string | null
          pickup_address: string
          pickup_datetime: string
          price_signature: string | null
          price_signature_nonce: string | null
          price_signature_timestamp: number | null
          reference_number: string | null
          to_location_id: string | null
          total_price: number
          trip_number: string
          updated_at: string
          vehicle_type_id: string
          wallet_deduction_amount: number
        }
        Insert: {
          booking_group_id?: string | null
          discount_amount?: number
          duration_hours?: number | null
          extra_hour_price?: number | null
          hourly_package?: string | null
          included_km?: number | null
          leg_index?: number | null
          refund_due?: number | null
          trip_type?: string
          adults?: number
          applied_multiplier?: number | null
          base_price: number
          booking_number: string
          booking_status?: string
          business_account_id: string
          cancellation_reason?: string | null
          cancelled_at?: string | null
          children?: number
          created_at?: string
          created_by_user_id: string
          customer_email: string
          customer_name: string
          customer_notes?: string | null
          customer_phone: string
          dropoff_address: string
          from_location_id: string
          id?: string
          infants?: number
          passenger_count?: number
          payment_status?: string | null
          pickup_address: string
          pickup_datetime: string
          price_signature?: string | null
          price_signature_nonce?: string | null
          price_signature_timestamp?: number | null
          reference_number?: string | null
          to_location_id: string | null
          total_price: number
          trip_number: string
          updated_at?: string
          vehicle_type_id: string
          wallet_deduction_amount: number
        }
        Update: {
          booking_group_id?: string | null
          discount_amount?: number
          duration_hours?: number | null
          extra_hour_price?: number | null
          hourly_package?: string | null
          included_km?: number | null
          leg_index?: number | null
          refund_due?: number | null
          trip_type?: string
          adults?: number
          applied_multiplier?: number | null
          base_price?: number
          booking_number?: string
          booking_status?: string
          business_account_id?: string
          cancellation_reason?: string | null
          cancelled_at?: string | null
          children?: number
          created_at?: string
          created_by_user_id?: string | null
          customer_email?: string
          customer_name?: string
          customer_notes?: string | null
          customer_phone?: string
          dropoff_address?: string
          from_location_id?: string
          id?: string
          infants?: number
          passenger_count?: number
          payment_status?: string | null
          pickup_address?: string
          pickup_datetime?: string
          price_signature?: string | null
          price_signature_nonce?: string | null
          price_signature_timestamp?: number | null
          reference_number?: string | null
          to_location_id?: string | null
          total_price?: number
          trip_number?: string
          updated_at?: string
          vehicle_type_id?: string
          wallet_deduction_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "business_bookings_booking_group_id_fkey"
            columns: ["booking_group_id"]
            isOneToOne: false
            referencedRelation: "business_booking_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_bookings_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_bookings_created_by_user_id_fkey"
            columns: ["created_by_user_id"]
            isOneToOne: false
            referencedRelation: "business_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_bookings_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_bookings_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_bookings_vehicle_type_id_fkey"
            columns: ["vehicle_type_id"]
            isOneToOne: false
            referencedRelation: "vehicle_types"
            referencedColumns: ["id"]
          },
        ]
      }
      business_email_log: {
        Row: {
          attempt: number
          business_account_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_message: string | null
          from_email: string
          id: string
          kind: string
          message_id: string | null
          provider: string
          related_id: string | null
          reply_to: string | null
          smtp_host: string | null
          status: string
          subject: string
          to_email: string
        }
        Insert: {
          attempt?: number
          business_account_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_message?: string | null
          from_email: string
          id?: string
          kind: string
          message_id?: string | null
          provider: string
          related_id?: string | null
          reply_to?: string | null
          smtp_host?: string | null
          status: string
          subject: string
          to_email: string
        }
        Update: {
          attempt?: number
          business_account_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_message?: string | null
          from_email?: string
          id?: string
          kind?: string
          message_id?: string | null
          provider?: string
          related_id?: string | null
          reply_to?: string | null
          smtp_host?: string | null
          status?: string
          subject?: string
          to_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_email_log_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      business_email_settings: {
        Row: {
          allow_platform_fallback: boolean
          business_account_id: string
          consecutive_failures: number
          created_at: string
          enabled: boolean
          from_email: string
          from_name: string
          last_success_at: string | null
          last_test_at: string | null
          last_test_error: string | null
          last_test_status: string | null
          provider_preset: string
          reply_to: string | null
          smtp_host: string
          smtp_password_encrypted: string
          smtp_password_key_version: number
          smtp_password_updated_at: string
          smtp_port: number
          smtp_secure: boolean
          smtp_username: string
          updated_at: string
        }
        Insert: {
          allow_platform_fallback?: boolean
          business_account_id: string
          consecutive_failures?: number
          created_at?: string
          enabled?: boolean
          from_email: string
          from_name: string
          last_success_at?: string | null
          last_test_at?: string | null
          last_test_error?: string | null
          last_test_status?: string | null
          provider_preset?: string
          reply_to?: string | null
          smtp_host: string
          smtp_password_encrypted: string
          smtp_password_key_version?: number
          smtp_password_updated_at?: string
          smtp_port?: number
          smtp_secure?: boolean
          smtp_username: string
          updated_at?: string
        }
        Update: {
          allow_platform_fallback?: boolean
          business_account_id?: string
          consecutive_failures?: number
          created_at?: string
          enabled?: boolean
          from_email?: string
          from_name?: string
          last_success_at?: string | null
          last_test_at?: string | null
          last_test_error?: string | null
          last_test_status?: string | null
          provider_preset?: string
          reply_to?: string | null
          smtp_host?: string
          smtp_password_encrypted?: string
          smtp_password_key_version?: number
          smtp_password_updated_at?: string
          smtp_port?: number
          smtp_secure?: boolean
          smtp_username?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_email_settings_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: true
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      business_quotation_item_addons: {
        Row: {
          addon_id: string
          child_ages: number[] | null
          created_at: string
          id: string
          item_id: string
          name_snapshot: string
          quantity: number
          total_price: number
          unit_price: number
        }
        Insert: {
          addon_id: string
          child_ages?: number[] | null
          created_at?: string
          id?: string
          item_id: string
          name_snapshot: string
          quantity: number
          total_price: number
          unit_price: number
        }
        Update: {
          addon_id?: string
          child_ages?: number[] | null
          created_at?: string
          id?: string
          item_id?: string
          name_snapshot?: string
          quantity?: number
          total_price?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "business_quotation_item_addons_addon_id_fkey"
            columns: ["addon_id"]
            isOneToOne: false
            referencedRelation: "addons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_quotation_item_addons_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "business_quotation_items"
            referencedColumns: ["id"]
          },
        ]
      }
      business_quotation_item_legs: {
        Row: {
          created_at: string
          dropoff_address: string
          from_location_id: string
          id: string
          item_id: string
          leg_index: number
          pickup_address: string
          pickup_datetime: string | null
          to_location_id: string
        }
        Insert: {
          created_at?: string
          dropoff_address: string
          from_location_id: string
          id?: string
          item_id: string
          leg_index: number
          pickup_address: string
          pickup_datetime?: string | null
          to_location_id: string
        }
        Update: {
          created_at?: string
          dropoff_address?: string
          from_location_id?: string
          id?: string
          item_id?: string
          leg_index?: number
          pickup_address?: string
          pickup_datetime?: string | null
          to_location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_quotation_item_legs_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "business_quotation_items"
            referencedColumns: ["id"]
          },
        ]
      }
      business_quotation_item_vehicle_options: {
        Row: {
          created_at: string
          id: string
          item_id: string
          net_base_price_aed: number
          net_total_aed: number
          sell_total_aed: number
          sort_order: number
          vehicle_type_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          item_id: string
          net_base_price_aed: number
          net_total_aed: number
          sell_total_aed: number
          sort_order?: number
          vehicle_type_id: string
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string
          net_base_price_aed?: number
          net_total_aed?: number
          sell_total_aed?: number
          sort_order?: number
          vehicle_type_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_quotation_item_vehicle_options_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "business_quotation_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_quotation_item_vehicle_options_vehicle_type_id_fkey"
            columns: ["vehicle_type_id"]
            isOneToOne: false
            referencedRelation: "vehicle_types"
            referencedColumns: ["id"]
          },
        ]
      }
      business_quotation_items: {
        Row: {
          adults: number
          business_account_id: string
          children: number
          conversion_error: string | null
          conversion_nonce: string
          converted_at: string | null
          converted_booking_id: string | null
          converted_booking_number: string | null
          converted_booking_removed_at: string | null
          converted_group_id: string | null
          created_at: string
          description: string | null
          dropoff_address: string | null
          duration_hours: number | null
          extra_hour_price: number | null
          from_location_id: string
          hourly_package: string | null
          id: string
          included_km: number | null
          infants: number
          markup_percent: number | null
          net_addons_price_aed: number
          net_base_price_aed: number
          net_quoted_at: string | null
          net_total_aed: number
          passenger_count: number
          pickup_address: string
          pickup_datetime: string | null
          price_mode: string
          quotation_id: string
          sell_total_aed: number
          sort_order: number
          to_location_id: string | null
          trip_type: string
          updated_at: string
          vehicle_type_id: string
        }
        Insert: {
          adults?: number
          business_account_id: string
          children?: number
          conversion_error?: string | null
          conversion_nonce?: string
          converted_at?: string | null
          converted_booking_id?: string | null
          converted_booking_number?: string | null
          converted_booking_removed_at?: string | null
          converted_group_id?: string | null
          created_at?: string
          description?: string | null
          dropoff_address?: string | null
          duration_hours?: number | null
          extra_hour_price?: number | null
          from_location_id: string
          hourly_package?: string | null
          id?: string
          included_km?: number | null
          infants?: number
          markup_percent?: number | null
          net_addons_price_aed?: number
          net_base_price_aed?: number
          net_quoted_at?: string | null
          net_total_aed?: number
          passenger_count?: number
          pickup_address: string
          pickup_datetime?: string | null
          price_mode?: string
          quotation_id: string
          sell_total_aed?: number
          sort_order?: number
          to_location_id?: string | null
          trip_type?: string
          updated_at?: string
          vehicle_type_id: string
        }
        Update: {
          adults?: number
          business_account_id?: string
          children?: number
          conversion_error?: string | null
          conversion_nonce?: string
          converted_at?: string | null
          converted_booking_id?: string | null
          converted_booking_number?: string | null
          converted_booking_removed_at?: string | null
          converted_group_id?: string | null
          created_at?: string
          description?: string | null
          dropoff_address?: string | null
          duration_hours?: number | null
          extra_hour_price?: number | null
          from_location_id?: string
          hourly_package?: string | null
          id?: string
          included_km?: number | null
          infants?: number
          markup_percent?: number | null
          net_addons_price_aed?: number
          net_base_price_aed?: number
          net_quoted_at?: string | null
          net_total_aed?: number
          passenger_count?: number
          pickup_address?: string
          pickup_datetime?: string | null
          price_mode?: string
          quotation_id?: string
          sell_total_aed?: number
          sort_order?: number
          to_location_id?: string | null
          trip_type?: string
          updated_at?: string
          vehicle_type_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bqi_quotation_fk"
            columns: ["quotation_id", "business_account_id"]
            isOneToOne: false
            referencedRelation: "business_quotations"
            referencedColumns: ["id", "business_account_id"]
          },
          {
            foreignKeyName: "business_quotation_items_converted_booking_id_fkey"
            columns: ["converted_booking_id"]
            isOneToOne: true
            referencedRelation: "business_bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_quotation_items_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_quotation_items_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_quotation_items_vehicle_type_id_fkey"
            columns: ["vehicle_type_id"]
            isOneToOne: false
            referencedRelation: "vehicle_types"
            referencedColumns: ["id"]
          },
        ]
      }
      business_quotation_number_counters: {
        Row: {
          business_account_id: string
          last_seq: number
          month_year: string
        }
        Insert: {
          business_account_id: string
          last_seq?: number
          month_year: string
        }
        Update: {
          business_account_id?: string
          last_seq?: number
          month_year?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_quotation_number_counters_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      business_quotations: {
        Row: {
          accepted_at: string | null
          business_account_id: string
          converted_at: string | null
          converting_started_at: string | null
          created_at: string
          created_by_user_id: string | null
          currency: string
          customer_company: string | null
          customer_email: string | null
          customer_name: string
          customer_phone: string | null
          default_markup_pct: number
          discount_aed: number
          exchange_rate: number
          id: string
          notes: string | null
          quotation_number: string
          rejected_at: string | null
          status: string
          subtotal_net_aed: number
          subtotal_sell_aed: number
          terms: string | null
          title: string | null
          total_sell_aed: number
          updated_at: string
          valid_until: string | null
        }
        Insert: {
          accepted_at?: string | null
          business_account_id: string
          converted_at?: string | null
          converting_started_at?: string | null
          created_at?: string
          created_by_user_id?: string | null
          currency?: string
          customer_company?: string | null
          customer_email?: string | null
          customer_name: string
          customer_phone?: string | null
          default_markup_pct?: number
          discount_aed?: number
          exchange_rate?: number
          id?: string
          notes?: string | null
          quotation_number?: string
          rejected_at?: string | null
          status?: string
          subtotal_net_aed?: number
          subtotal_sell_aed?: number
          terms?: string | null
          title?: string | null
          total_sell_aed?: number
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          accepted_at?: string | null
          business_account_id?: string
          converted_at?: string | null
          converting_started_at?: string | null
          created_at?: string
          created_by_user_id?: string | null
          currency?: string
          customer_company?: string | null
          customer_email?: string | null
          customer_name?: string
          customer_phone?: string | null
          default_markup_pct?: number
          discount_aed?: number
          exchange_rate?: number
          id?: string
          notes?: string | null
          quotation_number?: string
          rejected_at?: string | null
          status?: string
          subtotal_net_aed?: number
          subtotal_sell_aed?: number
          terms?: string | null
          title?: string | null
          total_sell_aed?: number
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_quotations_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_quotations_created_by_user_id_fkey"
            columns: ["created_by_user_id"]
            isOneToOne: false
            referencedRelation: "business_users"
            referencedColumns: ["id"]
          },
        ]
      }
      business_users: {
        Row: {
          auth_user_id: string
          business_account_id: string
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          is_active: boolean
          role: string
          updated_at: string
        }
        Insert: {
          auth_user_id: string
          business_account_id: string
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          is_active?: boolean
          role?: string
          updated_at?: string
        }
        Update: {
          auth_user_id?: string
          business_account_id?: string
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          is_active?: boolean
          role?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_users_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      cms_blocks: {
        Row: {
          content: Json
          key: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          content?: Json
          key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content?: Json
          key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      contact_submissions: {
        Row: {
          admin_notes: string | null
          created_at: string
          email: string
          id: string
          message: string
          name: string
          phone: string | null
          priority: string
          replied_at: string | null
          replied_by: string | null
          status: string
          subject: string
          updated_at: string
        }
        Insert: {
          admin_notes?: string | null
          created_at?: string
          email: string
          id?: string
          message: string
          name: string
          phone?: string | null
          priority?: string
          replied_at?: string | null
          replied_by?: string | null
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          admin_notes?: string | null
          created_at?: string
          email?: string
          id?: string
          message?: string
          name?: string
          phone?: string | null
          priority?: string
          replied_at?: string | null
          replied_by?: string | null
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: []
      }
      currency_settings: {
        Row: {
          created_at: string | null
          currency_code: string
          decimal_places: number | null
          display_order: number | null
          id: string
          is_default: boolean | null
          is_enabled: boolean | null
          is_featured: boolean | null
          name: string
          symbol: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          currency_code: string
          decimal_places?: number | null
          display_order?: number | null
          id?: string
          is_default?: boolean | null
          is_enabled?: boolean | null
          is_featured?: boolean | null
          name: string
          symbol: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          currency_code?: string
          decimal_places?: number | null
          display_order?: number | null
          id?: string
          is_default?: boolean | null
          is_enabled?: boolean | null
          is_featured?: boolean | null
          name?: string
          symbol?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      deleted_bookings: {
        Row: {
          booking_ids: string[]
          business_account_id: string | null
          customer_id: string | null
          deleted_at: string
          deleted_by: string | null
          deleted_by_name: string | null
          deleted_by_role: string
          expires_at: string
          id: string
          pickup_datetime: string | null
          snapshot: Json
          source: string
          summary: Json
          trip_label: string
          trip_type: string | null
        }
        Insert: {
          booking_ids: string[]
          business_account_id?: string | null
          customer_id?: string | null
          deleted_at?: string
          deleted_by?: string | null
          deleted_by_name?: string | null
          deleted_by_role: string
          expires_at?: string
          id?: string
          pickup_datetime?: string | null
          snapshot: Json
          source: string
          summary?: Json
          trip_label: string
          trip_type?: string | null
        }
        Update: {
          booking_ids?: string[]
          business_account_id?: string | null
          customer_id?: string | null
          deleted_at?: string
          deleted_by?: string | null
          deleted_by_name?: string | null
          deleted_by_role?: string
          expires_at?: string
          id?: string
          pickup_datetime?: string | null
          snapshot?: Json
          source?: string
          summary?: Json
          trip_label?: string
          trip_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deleted_bookings_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      email_verification_tokens: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          token: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          token: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          token?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_verification_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      exchange_rates: {
        Row: {
          base_currency: string | null
          created_at: string | null
          fetched_at: string | null
          id: string
          rate: number
          target_currency: string
        }
        Insert: {
          base_currency?: string | null
          created_at?: string | null
          fetched_at?: string | null
          id?: string
          rate: number
          target_currency: string
        }
        Update: {
          base_currency?: string | null
          created_at?: string | null
          fetched_at?: string | null
          id?: string
          rate?: number
          target_currency?: string
        }
        Relationships: []
      }
      location_aliases: {
        Row: {
          alias: string
          created_at: string
          id: string
          location_id: string
        }
        Insert: {
          alias: string
          created_at?: string
          id?: string
          location_id: string
        }
        Update: {
          alias?: string
          created_at?: string
          id?: string
          location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_aliases_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_types: {
        Row: {
          abbreviation: string
          color_config: Json
          created_at: string | null
          icon_name: string
          id: string
          is_active: boolean
          label: string
          name: string
          sort_order: number
        }
        Insert: {
          abbreviation: string
          color_config?: Json
          created_at?: string | null
          icon_name?: string
          id?: string
          is_active?: boolean
          label: string
          name: string
          sort_order?: number
        }
        Update: {
          abbreviation?: string
          color_config?: Json
          created_at?: string | null
          icon_name?: string
          id?: string
          is_active?: boolean
          label?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      locations: {
        Row: {
          address: string | null
          allow_dropoff: boolean | null
          allow_pickup: boolean | null
          city: string | null
          country_code: string
          country_slug: string
          created_at: string | null
          google_place_id: string | null
          google_place_types: string[] | null
          id: string
          is_active: boolean | null
          is_popular: boolean
          latitude: number | null
          location_type_id: string
          longitude: number | null
          name: string
          slug: string
          timezone: string | null
          zone_id: string | null
        }
        Insert: {
          address?: string | null
          allow_dropoff?: boolean | null
          allow_pickup?: boolean | null
          city?: string | null
          country_code: string
          country_slug: string
          created_at?: string | null
          google_place_id?: string | null
          google_place_types?: string[] | null
          id?: string
          is_active?: boolean | null
          is_popular?: boolean
          latitude?: number | null
          location_type_id: string
          longitude?: number | null
          name: string
          slug: string
          timezone?: string | null
          zone_id?: string | null
        }
        Update: {
          address?: string | null
          allow_dropoff?: boolean | null
          allow_pickup?: boolean | null
          city?: string | null
          country_code?: string
          country_slug?: string
          created_at?: string | null
          google_place_id?: string | null
          google_place_types?: string[] | null
          id?: string
          is_active?: boolean | null
          is_popular?: boolean
          latitude?: number | null
          location_type_id?: string
          longitude?: number | null
          name?: string
          slug?: string
          timezone?: string | null
          zone_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "locations_location_type_id_fkey"
            columns: ["location_type_id"]
            isOneToOne: false
            referencedRelation: "location_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locations_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "zones"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          created_at: string
          digest_frequency: string | null
          email_booking_updates: boolean | null
          email_new_user_registration: boolean | null
          email_payment_alerts: boolean | null
          email_security_alerts: boolean | null
          email_system_updates: boolean | null
          id: string
          push_booking_updates: boolean | null
          push_enabled: boolean | null
          push_new_user_registration: boolean | null
          push_security_alerts: boolean | null
          quiet_hours_enabled: boolean | null
          quiet_hours_end: string | null
          quiet_hours_start: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          digest_frequency?: string | null
          email_booking_updates?: boolean | null
          email_new_user_registration?: boolean | null
          email_payment_alerts?: boolean | null
          email_security_alerts?: boolean | null
          email_system_updates?: boolean | null
          id?: string
          push_booking_updates?: boolean | null
          push_enabled?: boolean | null
          push_new_user_registration?: boolean | null
          push_security_alerts?: boolean | null
          quiet_hours_enabled?: boolean | null
          quiet_hours_end?: string | null
          quiet_hours_start?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          digest_frequency?: string | null
          email_booking_updates?: boolean | null
          email_new_user_registration?: boolean | null
          email_payment_alerts?: boolean | null
          email_security_alerts?: boolean | null
          email_system_updates?: boolean | null
          id?: string
          push_booking_updates?: boolean | null
          push_enabled?: boolean | null
          push_new_user_registration?: boolean | null
          push_security_alerts?: boolean | null
          quiet_hours_enabled?: boolean | null
          quiet_hours_end?: string | null
          quiet_hours_start?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          category: Database["public"]["Enums"]["notification_category"]
          created_at: string | null
          data: Json | null
          id: string
          is_read: boolean | null
          link: string | null
          message: string
          read_at: string | null
          title: string
          type: string
          user_id: string
        }
        Insert: {
          category: Database["public"]["Enums"]["notification_category"]
          created_at?: string | null
          data?: Json | null
          id?: string
          is_read?: boolean | null
          link?: string | null
          message: string
          read_at?: string | null
          title: string
          type: string
          user_id: string
        }
        Update: {
          category?: Database["public"]["Enums"]["notification_category"]
          created_at?: string | null
          data?: Json | null
          id?: string
          is_read?: boolean | null
          link?: string | null
          message?: string
          read_at?: string | null
          title?: string
          type?: string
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
      pages: {
        Row: {
          content: Json
          created_at: string
          id: string
          kind: string
          published_at: string | null
          slug: string
          status: string
          template: string
          title: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          content?: Json
          created_at?: string
          id?: string
          kind?: string
          published_at?: string | null
          slug: string
          status?: string
          template: string
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content?: Json
          created_at?: string
          id?: string
          kind?: string
          published_at?: string | null
          slug?: string
          status?: string
          template?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pages_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      password_reset_tokens: {
        Row: {
          business_account_id: string | null
          created_at: string
          domain: string
          email: string
          expires_at: string
          id: string
          token: string
          used_at: string | null
        }
        Insert: {
          business_account_id?: string | null
          created_at?: string
          domain: string
          email: string
          expires_at: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          business_account_id?: string | null
          created_at?: string
          domain?: string
          email?: string
          expires_at?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "password_reset_tokens_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_methods: {
        Row: {
          billing_country: string | null
          billing_email: string | null
          billing_name: string | null
          business_account_id: string
          card_brand: string | null
          card_exp_month: number | null
          card_exp_year: number | null
          card_funding: string | null
          card_last4: string | null
          created_at: string | null
          id: string
          is_active: boolean | null
          is_default: boolean | null
          last_used_at: string | null
          payment_method_type: string
          stripe_payment_method_id: string
          updated_at: string | null
        }
        Insert: {
          billing_country?: string | null
          billing_email?: string | null
          billing_name?: string | null
          business_account_id: string
          card_brand?: string | null
          card_exp_month?: number | null
          card_exp_year?: number | null
          card_funding?: string | null
          card_last4?: string | null
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          is_default?: boolean | null
          last_used_at?: string | null
          payment_method_type: string
          stripe_payment_method_id: string
          updated_at?: string | null
        }
        Update: {
          billing_country?: string | null
          billing_email?: string | null
          billing_name?: string | null
          business_account_id?: string
          card_brand?: string | null
          card_exp_month?: number | null
          card_exp_year?: number | null
          card_funding?: string | null
          card_last4?: string | null
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          is_default?: boolean | null
          last_used_at?: string | null
          payment_method_type?: string
          stripe_payment_method_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_methods_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_methods_business_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          address_city: string | null
          address_country: string | null
          address_street: string | null
          avatar_url: string | null
          created_at: string
          date_of_birth: string | null
          email: string
          email_verified: boolean | null
          email_verified_at: string | null
          full_name: string | null
          id: string
          last_sign_in_at: string | null
          phone: string | null
          role: Database["public"]["Enums"]["user_role"]
          sign_in_count: number | null
          status: Database["public"]["Enums"]["user_status"]
          stripe_customer_id: string | null
          two_factor_enabled: boolean | null
          updated_at: string
        }
        Insert: {
          address_city?: string | null
          address_country?: string | null
          address_street?: string | null
          avatar_url?: string | null
          created_at?: string
          date_of_birth?: string | null
          email: string
          email_verified?: boolean | null
          email_verified_at?: string | null
          full_name?: string | null
          id: string
          last_sign_in_at?: string | null
          phone?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          sign_in_count?: number | null
          status?: Database["public"]["Enums"]["user_status"]
          stripe_customer_id?: string | null
          two_factor_enabled?: boolean | null
          updated_at?: string
        }
        Update: {
          address_city?: string | null
          address_country?: string | null
          address_street?: string | null
          avatar_url?: string | null
          created_at?: string
          date_of_birth?: string | null
          email?: string
          email_verified?: boolean | null
          email_verified_at?: string | null
          full_name?: string | null
          id?: string
          last_sign_in_at?: string | null
          phone?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          sign_in_count?: number | null
          status?: Database["public"]["Enums"]["user_status"]
          stripe_customer_id?: string | null
          two_factor_enabled?: boolean | null
          updated_at?: string
        }
        Relationships: []
      }
      resource_schedules: {
        Row: {
          booking_assignment_id: string | null
          created_at: string | null
          end_datetime: string
          id: string
          resource_id: string
          resource_type: string
          start_datetime: string
          status: string | null
          updated_at: string | null
          vendor_id: string | null
        }
        Insert: {
          booking_assignment_id?: string | null
          created_at?: string | null
          end_datetime: string
          id?: string
          resource_id: string
          resource_type: string
          start_datetime: string
          status?: string | null
          updated_at?: string | null
          vendor_id?: string | null
        }
        Update: {
          booking_assignment_id?: string | null
          created_at?: string | null
          end_datetime?: string
          id?: string
          resource_id?: string
          resource_type?: string
          start_datetime?: string
          status?: string | null
          updated_at?: string | null
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "resource_schedules_booking_assignment_id_fkey"
            columns: ["booking_assignment_id"]
            isOneToOne: false
            referencedRelation: "booking_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resource_schedules_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      resource_unavailability: {
        Row: {
          created_at: string | null
          created_by: string | null
          end_datetime: string
          id: string
          notes: string | null
          reason: string
          resource_id: string
          resource_type: string
          start_datetime: string
          updated_at: string | null
          vendor_id: string | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          end_datetime: string
          id?: string
          notes?: string | null
          reason: string
          resource_id: string
          resource_type: string
          start_datetime: string
          updated_at?: string | null
          vendor_id?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          end_datetime?: string
          id?: string
          notes?: string | null
          reason?: string
          resource_id?: string
          resource_type?: string
          start_datetime?: string
          updated_at?: string | null
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "resource_unavailability_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resource_unavailability_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      reviews: {
        Row: {
          added_by: string | null
          admin_responder_id: string | null
          admin_response: string | null
          admin_response_at: string | null
          booking_id: string | null
          created_at: string
          customer_id: string | null
          id: string
          is_featured: boolean
          photos: string[] | null
          rating: number
          review_text: string | null
          reviewer_name: string | null
          route_from: string | null
          route_to: string | null
          source: string
          status: Database["public"]["Enums"]["review_status"]
          updated_at: string
          vehicle_class: string | null
        }
        Insert: {
          added_by?: string | null
          admin_responder_id?: string | null
          admin_response?: string | null
          admin_response_at?: string | null
          booking_id?: string | null
          created_at?: string
          customer_id?: string | null
          id?: string
          is_featured?: boolean
          photos?: string[] | null
          rating: number
          review_text?: string | null
          reviewer_name?: string | null
          route_from?: string | null
          route_to?: string | null
          source?: string
          status?: Database["public"]["Enums"]["review_status"]
          updated_at?: string
          vehicle_class?: string | null
        }
        Update: {
          added_by?: string | null
          admin_responder_id?: string | null
          admin_response?: string | null
          admin_response_at?: string | null
          booking_id?: string | null
          created_at?: string
          customer_id?: string | null
          id?: string
          is_featured?: boolean
          photos?: string[] | null
          rating?: number
          review_text?: string | null
          reviewer_name?: string | null
          route_from?: string | null
          route_to?: string | null
          source?: string
          status?: Database["public"]["Enums"]["review_status"]
          updated_at?: string
          vehicle_class?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reviews_admin_responder_id_fkey"
            columns: ["admin_responder_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      routes: {
        Row: {
          created_at: string | null
          destination_location_id: string
          distance_km: number | null
          estimated_duration_minutes: number | null
          id: string
          image_alt: string | null
          image_url: string | null
          is_active: boolean | null
          is_popular: boolean | null
          origin_location_id: string
          route_name: string
          route_slug: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          destination_location_id: string
          distance_km?: number | null
          estimated_duration_minutes?: number | null
          id?: string
          image_alt?: string | null
          image_url?: string | null
          is_active?: boolean | null
          is_popular?: boolean | null
          origin_location_id: string
          route_name: string
          route_slug: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          destination_location_id?: string
          distance_km?: number | null
          estimated_duration_minutes?: number | null
          id?: string
          image_alt?: string | null
          image_url?: string | null
          is_active?: boolean | null
          is_popular?: boolean | null
          origin_location_id?: string
          route_name?: string
          route_slug?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "routes_destination_location_id_fkey"
            columns: ["destination_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "routes_origin_location_id_fkey"
            columns: ["origin_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_meta: {
        Row: {
          canonical_path: string | null
          created_at: string
          entity_id: string
          entity_type: string
          id: string
          meta_description: string | null
          meta_keywords: string | null
          meta_title: string | null
          nofollow: boolean
          noindex: boolean
          og_description: string | null
          og_image_url: string | null
          og_image_alt: string | null
          og_title: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          canonical_path?: string | null
          created_at?: string
          entity_id: string
          entity_type: string
          id?: string
          meta_description?: string | null
          meta_keywords?: string | null
          meta_title?: string | null
          nofollow?: boolean
          noindex?: boolean
          og_description?: string | null
          og_image_url?: string | null
          og_image_alt?: string | null
          og_title?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          canonical_path?: string | null
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: string
          meta_description?: string | null
          meta_keywords?: string | null
          meta_title?: string | null
          nofollow?: boolean
          noindex?: boolean
          og_description?: string | null
          og_image_url?: string | null
          og_image_alt?: string | null
          og_title?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "seo_meta_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_settings: {
        Row: {
          config: Json
          id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          config?: Json
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          config?: Json
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "seo_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      service_codes: {
        Row: {
          code: string
          created_at: string | null
          description: string
          from_location_type_id: string | null
          is_active: boolean | null
          service_type: string
          to_location_type_id: string | null
        }
        Insert: {
          code: string
          created_at?: string | null
          description: string
          from_location_type_id?: string | null
          is_active?: boolean | null
          service_type: string
          to_location_type_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string | null
          description?: string
          from_location_type_id?: string | null
          is_active?: boolean | null
          service_type?: string
          to_location_type_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_codes_from_location_type_id_fkey"
            columns: ["from_location_type_id"]
            isOneToOne: false
            referencedRelation: "location_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_codes_to_location_type_id_fkey"
            columns: ["to_location_type_id"]
            isOneToOne: false
            referencedRelation: "location_types"
            referencedColumns: ["id"]
          },
        ]
      }
      site_settings: {
        Row: {
          config: Json
          id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          config?: Json
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          config?: Json
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      theme_settings: {
        Row: {
          config: Json
          created_at: string
          id: string
          is_active: boolean | null
          name: string
          updated_at: string
        }
        Insert: {
          config: Json
          created_at?: string
          id?: string
          is_active?: boolean | null
          name: string
          updated_at?: string
        }
        Update: {
          config?: Json
          created_at?: string
          id?: string
          is_active?: boolean | null
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      trip_number_counters: {
        Row: {
          last_seq: number
          month_year: string
          service_code: string
        }
        Insert: {
          last_seq?: number
          month_year: string
          service_code: string
        }
        Update: {
          last_seq?: number
          month_year?: string
          service_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_number_counters_service_code_fkey"
            columns: ["service_code"]
            isOneToOne: false
            referencedRelation: "service_codes"
            referencedColumns: ["code"]
          },
        ]
      }
      trip_number_registry: {
        Row: {
          created_at: string
          trip_number: string
        }
        Insert: {
          created_at?: string
          trip_number: string
        }
        Update: {
          created_at?: string
          trip_number?: string
        }
        Relationships: []
      }
      user_activity_logs: {
        Row: {
          action: string
          created_at: string
          created_by: string | null
          details: Json | null
          id: string
          ip_address: unknown
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          action: string
          created_at?: string
          created_by?: string | null
          details?: Json | null
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          created_by?: string | null
          details?: Json | null
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_activity_logs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_activity_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicle_categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          name: string
          slug: string
          sort_order: number | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          name: string
          slug: string
          sort_order?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          name?: string
          slug?: string
          sort_order?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      vehicle_type_hourly_packages: {
        Row: {
          created_at: string
          currency: string
          extra_hour_price: number
          hours: number
          id: string
          included_km: number
          is_active: boolean
          package: string
          price: number
          updated_at: string
          vehicle_type_id: string
        }
        Insert: {
          created_at?: string
          currency?: string
          extra_hour_price?: number
          hours: number
          id?: string
          included_km?: number
          is_active?: boolean
          package: string
          price: number
          updated_at?: string
          vehicle_type_id: string
        }
        Update: {
          created_at?: string
          currency?: string
          extra_hour_price?: number
          hours?: number
          id?: string
          included_km?: number
          is_active?: boolean
          package?: string
          price?: number
          updated_at?: string
          vehicle_type_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vehicle_type_hourly_packages_vehicle_type_id_fkey"
            columns: ["vehicle_type_id"]
            isOneToOne: false
            referencedRelation: "vehicle_types"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicle_types: {
        Row: {
          business_price_multiplier: number | null
          category_id: string | null
          created_at: string | null
          description: string | null
          id: string
          image_url: string | null
          is_active: boolean | null
          luggage_capacity: number | null
          name: string
          passenger_capacity: number
          price_multiplier: number | null
          slug: string
          sort_order: number | null
          updated_at: string | null
        }
        Insert: {
          business_price_multiplier?: number | null
          category_id?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          luggage_capacity?: number | null
          name: string
          passenger_capacity: number
          price_multiplier?: number | null
          slug: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Update: {
          business_price_multiplier?: number | null
          category_id?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          luggage_capacity?: number | null
          name?: string
          passenger_capacity?: number
          price_multiplier?: number | null
          slug?: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vehicle_types_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "vehicle_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicles: {
        Row: {
          business_id: string
          category_id: string | null
          created_at: string
          fuel_type: string | null
          id: string
          is_available: boolean | null
          luggage_capacity: number | null
          make: string
          model: string
          primary_image_url: string | null
          registration_number: string
          seats: number | null
          transmission: string | null
          updated_at: string
          vehicle_type_id: string | null
          year: number
        }
        Insert: {
          business_id: string
          category_id?: string | null
          created_at?: string
          fuel_type?: string | null
          id?: string
          is_available?: boolean | null
          luggage_capacity?: number | null
          make: string
          model: string
          primary_image_url?: string | null
          registration_number: string
          seats?: number | null
          transmission?: string | null
          updated_at?: string
          vehicle_type_id?: string | null
          year: number
        }
        Update: {
          business_id?: string
          category_id?: string | null
          created_at?: string
          fuel_type?: string | null
          id?: string
          is_available?: boolean | null
          luggage_capacity?: number | null
          make?: string
          model?: string
          primary_image_url?: string | null
          registration_number?: string
          seats?: number | null
          transmission?: string | null
          updated_at?: string
          vehicle_type_id?: string | null
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "fk_vehicle_category"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "vehicle_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicles_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "vendor_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicles_vehicle_type_id_fkey"
            columns: ["vehicle_type_id"]
            isOneToOne: false
            referencedRelation: "vehicle_types"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_applications: {
        Row: {
          admin_notes: string | null
          banking_details: Json | null
          business_address: string | null
          business_city: string | null
          business_country_code: string | null
          business_description: string | null
          business_email: string | null
          business_name: string
          business_phone: string | null
          created_at: string
          documents: Json | null
          id: string
          registration_number: string | null
          rejection_reason: string | null
          review_history: Json
          reviewed_at: string | null
          reviewed_by: string | null
          status: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          admin_notes?: string | null
          banking_details?: Json | null
          business_address?: string | null
          business_city?: string | null
          business_country_code?: string | null
          business_description?: string | null
          business_email?: string | null
          business_name: string
          business_phone?: string | null
          created_at?: string
          documents?: Json | null
          id?: string
          registration_number?: string | null
          rejection_reason?: string | null
          review_history?: Json
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_notes?: string | null
          banking_details?: Json | null
          business_address?: string | null
          business_city?: string | null
          business_country_code?: string | null
          business_description?: string | null
          business_email?: string | null
          business_name?: string
          business_phone?: string | null
          created_at?: string
          documents?: Json | null
          id?: string
          registration_number?: string | null
          rejection_reason?: string | null
          review_history?: Json
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_applications_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_applications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_direct_bookings: {
        Row: {
          amount_paid: number
          booking_status: string
          cancellation_reason: string | null
          confirmation_sent_at: string | null
          created_at: string | null
          created_by: string
          currency: string
          customer_email: string | null
          customer_name: string
          customer_notes: string | null
          customer_phone: string
          driver_id: string
          dropoff_location: string | null
          id: string
          internal_notes: string | null
          last_notified_status: string | null
          payment_method: string | null
          payment_status: string
          pickup_datetime: string
          pickup_location: string
          reference_number: string
          return_datetime: string
          total_price: number
          updated_at: string | null
          vehicle_id: string
          vendor_id: string
        }
        Insert: {
          amount_paid?: number
          booking_status?: string
          cancellation_reason?: string | null
          confirmation_sent_at?: string | null
          created_at?: string | null
          created_by: string
          currency?: string
          customer_email?: string | null
          customer_name: string
          customer_notes?: string | null
          customer_phone: string
          driver_id: string
          dropoff_location?: string | null
          id?: string
          internal_notes?: string | null
          last_notified_status?: string | null
          payment_method?: string | null
          payment_status?: string
          pickup_datetime: string
          pickup_location: string
          reference_number?: string
          return_datetime: string
          total_price: number
          updated_at?: string | null
          vehicle_id: string
          vendor_id: string
        }
        Update: {
          amount_paid?: number
          booking_status?: string
          cancellation_reason?: string | null
          confirmation_sent_at?: string | null
          created_at?: string | null
          created_by?: string
          currency?: string
          customer_email?: string | null
          customer_name?: string
          customer_notes?: string | null
          customer_phone?: string
          driver_id?: string | null
          dropoff_location?: string | null
          id?: string
          internal_notes?: string | null
          last_notified_status?: string | null
          payment_method?: string | null
          payment_status?: string
          pickup_datetime?: string
          pickup_location?: string
          reference_number?: string
          return_datetime?: string | null
          total_price?: number
          updated_at?: string | null
          vehicle_id?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_direct_bookings_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "vendor_drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_direct_bookings_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_direct_bookings_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_drivers: {
        Row: {
          address: string | null
          city: string | null
          country_code: string | null
          created_at: string | null
          date_of_birth: string | null
          documents: Json | null
          email: string | null
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          employment_status: string | null
          first_name: string
          id: string
          is_active: boolean | null
          is_available: boolean | null
          joining_date: string | null
          last_name: string
          license_expiry: string
          license_number: string
          license_type: string | null
          notes: string | null
          phone: string
          updated_at: string | null
          vendor_id: string
        }
        Insert: {
          address?: string | null
          city?: string | null
          country_code?: string | null
          created_at?: string | null
          date_of_birth?: string | null
          documents?: Json | null
          email?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          employment_status?: string | null
          first_name: string
          id?: string
          is_active?: boolean | null
          is_available?: boolean | null
          joining_date?: string | null
          last_name: string
          license_expiry: string
          license_number: string
          license_type?: string | null
          notes?: string | null
          phone: string
          updated_at?: string | null
          vendor_id: string
        }
        Update: {
          address?: string | null
          city?: string | null
          country_code?: string | null
          created_at?: string | null
          date_of_birth?: string | null
          documents?: Json | null
          email?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          employment_status?: string | null
          first_name?: string
          id?: string
          is_active?: boolean | null
          is_available?: boolean | null
          joining_date?: string | null
          last_name?: string
          license_expiry?: string
          license_number?: string
          license_type?: string | null
          notes?: string | null
          phone?: string
          updated_at?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_drivers_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_suspensions: {
        Row: {
          id: string
          lift_note: string | null
          lifted_at: string | null
          lifted_by: string | null
          reason: string
          suspended_at: string
          suspended_by: string | null
          vendor_id: string
        }
        Insert: {
          id?: string
          lift_note?: string | null
          lifted_at?: string | null
          lifted_by?: string | null
          reason: string
          suspended_at?: string
          suspended_by?: string | null
          vendor_id: string
        }
        Update: {
          id?: string
          lift_note?: string | null
          lifted_at?: string | null
          lifted_by?: string | null
          reason?: string
          suspended_at?: string
          suspended_by?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_suspensions_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_monthly_statements: {
        Row: {
          business_account_id: string
          closing_balance: number
          created_at: string | null
          email_sent_at: string | null
          email_status: string | null
          id: string
          opening_balance: number
          pdf_generated_at: string | null
          pdf_url: string | null
          statement_month: number
          statement_year: number
          total_credits: number | null
          total_debits: number | null
          transaction_count: number | null
          updated_at: string | null
        }
        Insert: {
          business_account_id: string
          closing_balance: number
          created_at?: string | null
          email_sent_at?: string | null
          email_status?: string | null
          id?: string
          opening_balance: number
          pdf_generated_at?: string | null
          pdf_url?: string | null
          statement_month: number
          statement_year: number
          total_credits?: number | null
          total_debits?: number | null
          transaction_count?: number | null
          updated_at?: string | null
        }
        Update: {
          business_account_id?: string
          closing_balance?: number
          created_at?: string | null
          email_sent_at?: string | null
          email_status?: string | null
          id?: string
          opening_balance?: number
          pdf_generated_at?: string | null
          pdf_url?: string | null
          statement_month?: number
          statement_year?: number
          total_credits?: number | null
          total_debits?: number | null
          transaction_count?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_monthly_statements_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_notification_history: {
        Row: {
          body: string | null
          business_account_id: string
          channel: string
          created_at: string | null
          delivered_at: string | null
          error_message: string | null
          id: string
          max_retries: number | null
          metadata: Json | null
          next_retry_at: string | null
          notification_type: string
          recipient_email: string | null
          recipient_phone: string | null
          retry_count: number | null
          sent_at: string | null
          status: string
          subject: string | null
          updated_at: string | null
        }
        Insert: {
          body?: string | null
          business_account_id: string
          channel: string
          created_at?: string | null
          delivered_at?: string | null
          error_message?: string | null
          id?: string
          max_retries?: number | null
          metadata?: Json | null
          next_retry_at?: string | null
          notification_type: string
          recipient_email?: string | null
          recipient_phone?: string | null
          retry_count?: number | null
          sent_at?: string | null
          status?: string
          subject?: string | null
          updated_at?: string | null
        }
        Update: {
          body?: string | null
          business_account_id?: string
          channel?: string
          created_at?: string | null
          delivered_at?: string | null
          error_message?: string | null
          id?: string
          max_retries?: number | null
          metadata?: Json | null
          next_retry_at?: string | null
          notification_type?: string
          recipient_email?: string | null
          recipient_phone?: string | null
          retry_count?: number | null
          sent_at?: string | null
          status?: string
          subject?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_notification_history_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_transactions: {
        Row: {
          amount: number
          balance_after: number
          business_account_id: string
          created_at: string
          created_by: string
          currency: string | null
          description: string
          exchange_rate: number | null
          id: string
          metadata: Json | null
          original_amount: number | null
          original_currency: string | null
          reference_id: string | null
          stripe_payment_intent_id: string | null
          transaction_type: string
        }
        Insert: {
          amount: number
          balance_after: number
          business_account_id: string
          created_at?: string
          created_by: string
          currency?: string | null
          description: string
          exchange_rate?: number | null
          id?: string
          metadata?: Json | null
          original_amount?: number | null
          original_currency?: string | null
          reference_id?: string | null
          stripe_payment_intent_id?: string | null
          transaction_type: string
        }
        Update: {
          amount?: number
          balance_after?: number
          business_account_id?: string
          created_at?: string
          created_by?: string
          currency?: string | null
          description?: string
          exchange_rate?: number | null
          id?: string
          metadata?: Json | null
          original_amount?: number | null
          original_currency?: string | null
          reference_id?: string | null
          stripe_payment_intent_id?: string | null
          transaction_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_transactions_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      zone_pricing: {
        Row: {
          base_price: number
          created_at: string | null
          currency: string | null
          from_zone_id: string
          id: string
          is_active: boolean | null
          to_zone_id: string
          updated_at: string | null
        }
        Insert: {
          base_price: number
          created_at?: string | null
          currency?: string | null
          from_zone_id: string
          id?: string
          is_active?: boolean | null
          to_zone_id: string
          updated_at?: string | null
        }
        Update: {
          base_price?: number
          created_at?: string | null
          currency?: string | null
          from_zone_id?: string
          id?: string
          is_active?: boolean | null
          to_zone_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "zone_pricing_from_zone_id_fkey"
            columns: ["from_zone_id"]
            isOneToOne: false
            referencedRelation: "zones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "zone_pricing_to_zone_id_fkey"
            columns: ["to_zone_id"]
            isOneToOne: false
            referencedRelation: "zones"
            referencedColumns: ["id"]
          },
        ]
      }
      zones: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          is_active: boolean | null
          name: string
          slug: string
          sort_order: number | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          name: string
          slug: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          name?: string
          slug?: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      daily_transaction_summary: {
        Row: {
          avg_transaction: number | null
          business_account_id: string | null
          currency: string | null
          day: string | null
          net_amount: number | null
          total_credits: number | null
          total_debits: number | null
          transaction_count: number | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_transactions_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_transaction_summary: {
        Row: {
          admin_adjustment_count: number | null
          avg_transaction: number | null
          booking_deduction_count: number | null
          business_account_id: string | null
          credit_added_count: number | null
          currency: string | null
          month: string | null
          net_amount: number | null
          refund_count: number | null
          total_credits: number | null
          total_debits: number | null
          transaction_count: number | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_transactions_business_account_id_fkey"
            columns: ["business_account_id"]
            isOneToOne: false
            referencedRelation: "business_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      add_to_wallet: {
        Args: {
          p_amount: number
          p_business_id: string
          p_created_by?: string
          p_description: string
          p_reference_id?: string
          p_stripe_payment_intent_id?: string
          p_transaction_type: string
        }
        Returns: number
      }
      admin_adjust_wallet: {
        Args: {
          p_admin_user_id: string
          p_amount: number
          p_business_account_id: string
          p_currency?: string
          p_reason: string
        }
        Returns: Json
      }
      admin_delete_business: {
        Args: { p_business_id: string }
        Returns: undefined
      }
      approve_vendor_application: {
        Args: {
          p_admin_notes?: string
          p_application_id: string
          p_expected_updated_at: string
        }
        Returns: Json
      }
      calculate_distance_km: {
        Args: { lat1: number; lat2: number; lon1: number; lon2: number }
        Returns: number
      }
      cancel_business_booking_with_refund: {
        Args: {
          p_actor_business_user_id?: string
          p_actor_name?: string
          p_booking_id: string
          p_cancellation_reason: string
          p_refund_amount?: number
        }
        Returns: {
          new_balance: number
          refund_amount: number
        }[]
      }
      check_low_balance_alert: {
        Args: { p_business_account_id: string }
        Returns: {
          current_balance: number
          last_alert_sent_at: string
          should_send: boolean
          threshold: number
        }[]
      }
      cleanup_expired_password_reset_tokens: { Args: never; Returns: number }
      cleanup_expired_verification_tokens: { Args: never; Returns: number }
      convert_currency: {
        Args: {
          p_amount: number
          p_from_currency?: string
          p_to_currency?: string
        }
        Returns: number
      }
      create_admin_notification: {
        Args: {
          p_category: Database["public"]["Enums"]["notification_category"]
          p_data?: Json
          p_link?: string
          p_message: string
          p_title: string
          p_type: string
        }
        Returns: undefined
      }
      create_booking_with_wallet_deduction: {
        Args: {
          p_adults?: number
          p_base_price: number
          p_business_id: string
          p_children?: number
          p_created_by_user_id: string
          p_customer_email: string
          p_customer_name: string
          p_customer_notes?: string
          p_customer_phone: string
          p_dropoff_address: string
          p_from_location_id: string
          p_infants?: number
          p_passenger_count: number
          p_pickup_address: string
          p_pickup_datetime: string
          p_price_signature?: string
          p_price_signature_nonce?: string
          p_price_signature_timestamp?: number
          p_reference_number?: string
          p_to_location_id: string
          p_total_price: number
          p_vehicle_type_id: string
        }
        Returns: string
      }
      create_business_trip_with_wallet_deduction: {
        Args: {
          p_adults: number
          p_business_id: string
          p_children: number
          p_created_by_user_id: string
          p_customer_email: string
          p_customer_name: string
          p_customer_notes?: string
          p_customer_phone: string
          p_discount_amount: number
          p_discount_percent: number
          p_duration_hours?: number
          p_extra_hour_price?: number
          p_hourly_package?: string
          p_included_km?: number
          p_infants: number
          p_legs: Json
          p_passenger_count: number
          p_price_signature?: string
          p_price_signature_nonce?: string
          p_price_signature_timestamp?: number
          p_reference_number?: string
          p_subtotal: number
          p_total_price: number
          p_trip_type: string
          p_vehicle_type_id: string
        }
        Returns: Json
      }
      create_business_notification: {
        Args: {
          p_business_user_auth_id: string
          p_category: Database["public"]["Enums"]["notification_category"]
          p_data?: Json
          p_link?: string
          p_message: string
          p_title: string
          p_type: string
        }
        Returns: undefined
      }
      create_customer_notification: {
        Args: {
          p_category: Database["public"]["Enums"]["notification_category"]
          p_data?: Json
          p_link?: string
          p_message: string
          p_title: string
          p_type: string
          p_user_id: string
        }
        Returns: undefined
      }
      create_vendor_notification: {
        Args: {
          p_category: Database["public"]["Enums"]["notification_category"]
          p_data?: Json
          p_link?: string
          p_message: string
          p_title: string
          p_type: string
          p_vendor_app_id: string
        }
        Returns: undefined
      }
      decrypt_stripe_access_token: {
        Args: { p_business_account_id: string }
        Returns: string
      }
      decrypt_stripe_refresh_token: {
        Args: { p_business_account_id: string }
        Returns: string
      }
      deduct_from_wallet: {
        Args: {
          p_amount: number
          p_booking_id?: string
          p_business_account_id: string
          p_currency?: string
          p_description: string
        }
        Returns: Json
      }
      derive_transfer_service_code: {
        Args: { p_from_location_type_id: string; p_to_location_type_id: string }
        Returns: string
      }
      disconnect_stripe_account: {
        Args: { p_business_account_id: string }
        Returns: undefined
      }
      encrypt_and_store_stripe_tokens: {
        Args: {
          p_access_token: string
          p_business_account_id: string
          p_connected_account_id: string
          p_refresh_token: string
        }
        Returns: undefined
      }
      export_transactions: {
        Args: {
          p_business_account_id: string
          p_currency?: string
          p_end_date?: string
          p_limit?: number
          p_start_date?: string
          p_transaction_types?: string[]
        }
        Returns: {
          amount: number
          balance_after: number
          created_by: string
          currency: string
          description: string
          exchange_rate: number
          original_amount: number
          original_currency: string
          reference_id: string
          stripe_payment_intent_id: string
          transaction_date: string
          transaction_id: string
          transaction_type: string
        }[]
      }
      freeze_business_wallet: {
        Args: {
          p_admin_user_id: string
          p_business_account_id: string
          p_reason: string
        }
        Returns: Json
      }
      generate_booking_number: { Args: never; Returns: string }
      generate_monthly_statement_data: {
        Args: { p_business_account_id: string; p_month: number; p_year: number }
        Returns: {
          closing_balance: number
          opening_balance: number
          total_credits: number
          total_debits: number
          transaction_count: number
        }[]
      }
      generate_trip_number: {
        Args: { p_service_code: string }
        Returns: string
      }
      get_admin_audit_log: {
        Args: {
          p_action_types?: string[]
          p_admin_user_id?: string
          p_business_account_id?: string
          p_end_date?: string
          p_limit?: number
          p_offset?: number
          p_start_date?: string
        }
        Returns: {
          action_type: string
          admin_email: string
          admin_user_id: string
          amount: number
          business_account_id: string
          business_name: string
          created_at: string
          currency: string
          id: string
          metadata: Json
          new_balance: number
          previous_balance: number
          reason: string
        }[]
      }
      get_admin_user_ids: {
        Args: never
        Returns: {
          user_id: string
        }[]
      }
      get_business_booking_counts: {
        Args: never
        Returns: {
          business_account_id: string
          total_bookings: number
        }[]
      }
      get_business_by_custom_domain: {
        Args: { p_domain: string }
        Returns: {
          brand_name: string
          business_name: string
          custom_domain: string
          id: string
          logo_url: string
          subdomain: string
          theme_config: Json
        }[]
      }
      get_business_payment_methods: {
        Args: { p_business_id: string }
        Returns: {
          card_brand: string
          card_exp_month: number
          card_exp_year: number
          card_last4: string
          id: string
          is_default: boolean
          last_used_at: string
          payment_method_type: string
          stripe_payment_method_id: string
        }[]
      }
      get_business_user_by_email: {
        Args: { p_email: string }
        Returns: {
          auth_user_id: string
          business_account_id: string
          custom_domain: string
          status: string
          subdomain: string
        }[]
      }
      get_default_currency: { Args: never; Returns: string }
      get_default_payment_method: {
        Args: { p_business_id: string }
        Returns: {
          card_brand: string
          card_last4: string
          id: string
          payment_method_type: string
          stripe_payment_method_id: string
        }[]
      }
      get_enabled_currencies: {
        Args: never
        Returns: {
          currency_code: string
          decimal_places: number
          display_order: number
          is_default: boolean
          name: string
          symbol: string
        }[]
      }
      get_exchange_rate: {
        Args: { p_from_currency?: string; p_to_currency?: string }
        Returns: number
      }
      get_featured_reviews: {
        Args: { p_limit?: number }
        Returns: {
          admin_responder_id: string | null
          admin_response: string | null
          admin_response_at: string | null
          booking_id: string
          created_at: string
          customer_id: string
          id: string
          is_featured: boolean
          photos: string[] | null
          rating: number
          review_text: string | null
          route_from: string | null
          route_to: string | null
          status: Database["public"]["Enums"]["review_status"]
          updated_at: string
          vehicle_class: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "reviews"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_location_hierarchy: { Args: { city_id: string }; Returns: Json }
      get_or_create_notification_preferences: {
        Args: { p_user_id: string }
        Returns: {
          created_at: string
          digest_frequency: string | null
          email_booking_updates: boolean | null
          email_new_user_registration: boolean | null
          email_payment_alerts: boolean | null
          email_security_alerts: boolean | null
          email_system_updates: boolean | null
          id: string
          push_booking_updates: boolean | null
          push_enabled: boolean | null
          push_new_user_registration: boolean | null
          push_security_alerts: boolean | null
          quiet_hours_enabled: boolean | null
          quiet_hours_end: string | null
          quiet_hours_start: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "notification_preferences"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_pending_reviews_count: { Args: never; Returns: number }
      get_popular_locations: {
        Args: never
        Returns: {
          address: string
          allow_dropoff: boolean
          allow_pickup: boolean
          city: string
          country_code: string
          country_slug: string
          id: string
          latitude: number
          location_type_icon: string
          location_type_id: string
          location_type_label: string
          location_type_sort: number
          longitude: number
          name: string
          slug: string
        }[]
      }
      get_popular_routes: {
        Args: { limit_count?: number }
        Returns: {
          destination_city: string
          destination_location_id: string
          destination_name: string
          distance_km: number
          estimated_duration_minutes: number
          id: string
          image_alt: string | null
          image_url: string | null
          origin_city: string
          origin_location_id: string
          origin_name: string
          route_slug: string
        }[]
      }
      get_review_stats: {
        Args: never
        Returns: {
          average_rating: number
          rating_1_count: number
          rating_1_percent: number
          rating_2_count: number
          rating_2_percent: number
          rating_3_count: number
          rating_3_percent: number
          rating_4_count: number
          rating_4_percent: number
          rating_5_count: number
          rating_5_percent: number
          total_reviews: number
        }[]
      }
      get_transaction_statistics: {
        Args: {
          p_business_account_id: string
          p_currency?: string
          p_end_date?: string
          p_max_amount?: number
          p_min_amount?: number
          p_start_date?: string
          p_transaction_types?: string[]
        }
        Returns: Json
      }
      get_user_role: {
        Args: { user_id: string }
        Returns: Database["public"]["Enums"]["user_role"]
      }
      get_vehicle_type_rating: {
        Args: { p_vehicle_type_id: string }
        Returns: {
          average_rating: number
          review_count: number
        }[]
      }
      get_vendor_user_id: { Args: { p_vendor_app_id: string }; Returns: string }
      is_admin: { Args: { user_id: string }; Returns: boolean }
      link_guest_bookings: { Args: { p_user_id: string }; Returns: number }
      expire_unpaid_bookings: { Args: { p_force?: boolean }; Returns: number }
      get_unpaid_expiry_job: {
        Args: never
        Returns: { schedule: string; active: boolean }[]
      }
      log_business_activity: {
        Args: {
          p_action: string
          p_actor_auth_user_id?: string
          p_actor_business_user_id?: string
          p_actor_email?: string
          p_actor_name?: string
          p_actor_role?: string
          p_actor_type: string
          p_amount?: number
          p_business_account_id: string
          p_category: string
          p_changes?: Json
          p_currency?: string
          p_entity_id?: string
          p_entity_label?: string
          p_entity_type?: string
          p_ip_address?: string
          p_metadata?: Json
          p_request_id?: string
          p_severity?: string
          p_user_agent?: string
        }
        Returns: string
      }
      log_business_activity_batch: {
        Args: { p_rows: Json }
        Returns: number
      }
      purge_business_activity: {
        Args: { p_before: string; p_business_account_id: string }
        Returns: number
      }
      prune_business_email_log: {
        Args: { p_max_rows_per_account?: number; p_retention_days?: number }
        Returns: number
      }
      log_user_activity: {
        Args: {
          p_action: string
          p_details?: Json
          p_ip_address?: unknown
          p_user_agent?: string
          p_user_id: string
        }
        Returns: string
      }
      mark_all_notifications_read: {
        Args: {
          p_category?: Database["public"]["Enums"]["notification_category"]
          p_user_id: string
        }
        Returns: undefined
      }
      mark_notification_read: {
        Args: { p_notification_id: string }
        Returns: undefined
      }
      next_business_booking_number: {
        Args: { p_at?: string }
        Returns: string
      }
      prune_notifications: {
        Args: {
          p_max_rows_per_user?: number
          p_read_retention_days?: number
          p_unread_retention_days?: number
        }
        Returns: number
      }
      purge_trashed_bookings: {
        Args: { p_all?: boolean; p_trash_id?: string }
        Returns: number
      }
      restore_trashed_trip: {
        Args: {
          p_actor_auth_id?: string
          p_actor_name?: string
          p_actor_role?: string
          p_business_account_id?: string
          p_trash_id: string
        }
        Returns: Json
      }
      trash_business_trip: {
        Args: {
          p_actor_auth_id: string
          p_actor_name: string
          p_actor_role: string
          p_booking_ids: string[]
        }
        Returns: string
      }
      trash_business_trips: {
        Args: {
          p_actor_auth_id: string
          p_actor_name: string
          p_actor_role: string
          p_booking_ids: string[]
        }
        Returns: string[]
      }
      trash_customer_trip: {
        Args: {
          p_actor_auth_id: string
          p_actor_name: string
          p_actor_role: string
          p_booking_ids: string[]
        }
        Returns: string
      }
      delete_notification: {
        Args: { p_notification_id: string }
        Returns: number
      }
      clear_read_notifications: {
        Args: {
          p_category?: Database["public"]["Enums"]["notification_category"]
        }
        Returns: number
      }
      count_notification_purge: {
        Args: { p_all_users?: boolean; p_before?: string }
        Returns: Json
      }
      purge_notifications: {
        Args: { p_all_users?: boolean; p_before?: string }
        Returns: number
      }
      record_wallet_notification: {
        Args: {
          p_body?: string
          p_business_account_id: string
          p_channel: string
          p_metadata?: Json
          p_notification_type: string
          p_recipient_email?: string
          p_subject?: string
        }
        Returns: string
      }
      refund_business_booking: {
        Args: {
          p_admin_email: string
          p_amount: number
          p_booking_id: string
          p_reason: string
        }
        Returns: {
          new_balance: number
          refundable_after: number
          refunded_amount: number
          total_refunded: number
        }[]
      }
      reinstate_vendor: {
        Args: { p_note?: string; p_vendor_id: string }
        Returns: Json
      }
      reject_vendor_application: {
        Args: {
          p_admin_notes?: string
          p_application_id: string
          p_expected_updated_at: string
          p_rejection_reason: string
        }
        Returns: Json
      }
      suspend_vendor: {
        Args: { p_reason: string; p_vendor_id: string }
        Returns: Json
      }
      is_vendor_suspended: { Args: { p_vendor_id: string }; Returns: boolean }
      search_locations: {
        Args: { result_limit?: number; search_query: string }
        Returns: {
          address: string
          allow_dropoff: boolean
          allow_pickup: boolean
          city: string
          country_code: string
          country_slug: string
          id: string
          latitude: number
          location_type_icon: string
          location_type_id: string
          location_type_label: string
          location_type_sort: number
          longitude: number
          name: string
          relevance: number
          slug: string
        }[]
      }
      search_transactions: {
        Args: {
          p_business_account_id: string
          p_limit?: number
          p_search_query: string
        }
        Returns: {
          amount: number
          balance_after: number
          currency: string
          description: string
          rank: number
          transaction_date: string
          transaction_id: string
          transaction_type: string
        }[]
      }
      set_spending_limits: {
        Args: {
          p_admin_user_id: string
          p_business_account_id: string
          p_enabled?: boolean
          p_max_daily_spend?: number
          p_max_monthly_spend?: number
          p_max_transaction_amount?: number
          p_reason?: string
        }
        Returns: Json
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      swap_quotation_item_vehicle: {
        Args: { p_item_id: string; p_vehicle_type_id: string }
        Returns: undefined
      }
      unfreeze_business_wallet: {
        Args: {
          p_admin_user_id: string
          p_business_account_id: string
          p_reason: string
        }
        Returns: Json
      }
      update_last_low_balance_alert: {
        Args: { p_business_account_id: string }
        Returns: boolean
      }
      update_notification_status: {
        Args: {
          p_error_message?: string
          p_notification_id: string
          p_status: string
        }
        Returns: boolean
      }
      user_has_vendor_application: {
        Args: { user_uuid: string }
        Returns: boolean
      }
      verify_email_with_token: { Args: { p_token: string }; Returns: Json }
    }
    Enums: {
      blog_post_status: "draft" | "published" | "archived"
      booking_status:
        | "pending"
        | "confirmed"
        | "assigned"
        | "in_progress"
        | "completed"
        | "cancelled"
      communication_direction: "inbound" | "outbound"
      communication_status: "sent" | "delivered" | "failed" | "read"
      communication_type: "email" | "sms" | "call" | "push_notification"
      notification_category:
        | "booking"
        | "user"
        | "vendor_application"
        | "review"
        | "payment"
        | "system"
      payment_status:
        | "pending"
        | "processing"
        | "completed"
        | "failed"
        | "refunded"
      review_status: "pending" | "approved" | "rejected"
      rule_type: "night" | "holiday" | "peak" | "weekend"
      user_role: "admin" | "customer" | "vendor" | "driver" | "business"
      user_status: "active" | "inactive" | "suspended"
      vehicle_status: "active" | "maintenance" | "inactive" | "retired"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      blog_post_status: ["draft", "published", "archived"],
      booking_status: [
        "pending",
        "confirmed",
        "assigned",
        "in_progress",
        "completed",
        "cancelled",
      ],
      communication_direction: ["inbound", "outbound"],
      communication_status: ["sent", "delivered", "failed", "read"],
      communication_type: ["email", "sms", "call", "push_notification"],
      notification_category: [
        "booking",
        "user",
        "vendor_application",
        "review",
        "payment",
        "system",
      ],
      payment_status: [
        "pending",
        "processing",
        "completed",
        "failed",
        "refunded",
      ],
      review_status: ["pending", "approved", "rejected"],
      rule_type: ["night", "holiday", "peak", "weekend"],
      user_role: ["admin", "customer", "vendor", "driver", "business"],
      user_status: ["active", "inactive", "suspended"],
      vehicle_status: ["active", "maintenance", "inactive", "retired"],
    },
  },
} as const
