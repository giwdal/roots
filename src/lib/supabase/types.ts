
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "absences": {
                  Row: {
                    "created_at": string,"created_by": string | null,"employee_id": string,"ends_on": string,"half_day": boolean,"id": string,"kind": string,"note": string | null,"org_id": string,"starts_on": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id": string,"ends_on": string,"half_day"?: boolean,"id"?: string,"kind": string,"note"?: string | null,"org_id": string,"starts_on": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id"?: string,"ends_on"?: string,"half_day"?: boolean,"id"?: string,"kind"?: string,"note"?: string | null,"org_id"?: string,"starts_on"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "absences_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "absences_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"api_keys": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expires_at": string | null,"id": string,"key_hash": string,"last_used_at": string | null,"name": string,"org_id": string,"permissions": (string)[],"prefix": string,"revoked_at": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"key_hash": string,"last_used_at"?: string | null,"name": string,"org_id": string,"permissions"?: (string)[],"prefix": string,"revoked_at"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"key_hash"?: string,"last_used_at"?: string | null,"name"?: string,"org_id"?: string,"permissions"?: (string)[],"prefix"?: string,"revoked_at"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "api_keys_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"api_rate": {
                  Row: {
                    "key": string,"minute": string,"n": number
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"minute": string,"n"?: number
                  }
                  Update: {
                    "key"?: string,"minute"?: string,"n"?: number
                  }
                  Relationships: [
                    
                  ]
                },"artists": {
                  Row: {
                    "contact_id": string | null,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"description": string | null,"id": string,"links": (string)[],"name": string,"notes": string | null,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"id"?: string,"links"?: (string)[],"name": string,"notes"?: string | null,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"id"?: string,"links"?: (string)[],"name"?: string,"notes"?: string | null,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "artists_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artists_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"assistant_chats": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"messages": NonNullable<Json>,"model": string,"org_id": string,"starred": boolean,"title": string,"updated_at": string,"updated_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"messages"?: NonNullable<Json>,"model"?: string,"org_id": string,"starred"?: boolean,"title"?: string,"updated_at"?: string,"updated_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"messages"?: NonNullable<Json>,"model"?: string,"org_id"?: string,"starred"?: boolean,"title"?: string,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "assistant_chats_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"at": string,"id": number,"new": Json | null,"old": Json | null,"org_id": string | null,"row_id": string,"table_name": string,"via": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"at"?: string,"id"?: never,"new"?: Json | null,"old"?: Json | null,"org_id"?: string | null,"row_id": string,"table_name": string,"via"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"at"?: string,"id"?: never,"new"?: Json | null,"old"?: Json | null,"org_id"?: string | null,"row_id"?: string,"table_name"?: string,"via"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"cash_accounts": {
                  Row: {
                    "active": boolean,"created_at": string,"created_by": string | null,"id": string,"kind": string,"name": string,"opening_cents": number,"opening_on": string,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"name": string,"opening_cents"?: number,"opening_on"?: string,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"name"?: string,"opening_cents"?: number,"opening_on"?: string,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_accounts_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_closings": {
                  Row: {
                    "account_id": string,"balance_cents": number,"counted_cents": number | null,"created_at": string,"created_by": string | null,"id": string,"month": string,"note": string | null,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"balance_cents": number,"counted_cents"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"month": string,"note"?: string | null,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "account_id"?: string,"balance_cents"?: number,"counted_cents"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"month"?: string,"note"?: string | null,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_closings_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "cash_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_closings_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_entries": {
                  Row: {
                    "account_id": string,"amount_cents": number,"booked_on": string,"category": string | null,"contact_id": string | null,"counterparty": string | null,"created_at": string,"created_by": string | null,"description": string,"document_id": string | null,"id": string,"number": string | null,"org_id": string,"reverses_id": string | null,"sphere": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount_cents": number,"booked_on": string,"category"?: string | null,"contact_id"?: string | null,"counterparty"?: string | null,"created_at"?: string,"created_by"?: string | null,"description": string,"document_id"?: string | null,"id"?: string,"number"?: string | null,"org_id": string,"reverses_id"?: string | null,"sphere"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "account_id"?: string,"amount_cents"?: number,"booked_on"?: string,"category"?: string | null,"contact_id"?: string | null,"counterparty"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string,"document_id"?: string | null,"id"?: string,"number"?: string | null,"org_id"?: string,"reverses_id"?: string | null,"sphere"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_entries_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "cash_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_entries_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_entries_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_entries_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_entries_reverses_id_fkey"
      columns: ["reverses_id"]
isOneToOne: true
      referencedRelation: "cash_entries"
      referencedColumns: ["id"]
    }
                  ]
                },"checkins": {
                  Row: {
                    "checked_in_at": string,"checked_in_by": string | null,"contact_id": string | null,"created_at": string,"created_by": string | null,"event_id": string,"guest_entry_id": string | null,"id": string,"membership_id": string | null,"org_id": string,"override": boolean,"ticket_id": string | null,"updated_at": string,"updated_by": string | null,"via": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_in_at"?: string,"checked_in_by"?: string | null,"contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"event_id": string,"guest_entry_id"?: string | null,"id"?: string,"membership_id"?: string | null,"org_id": string,"override"?: boolean,"ticket_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"via": string
                  }
                  Update: {
                    "checked_in_at"?: string,"checked_in_by"?: string | null,"contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"event_id"?: string,"guest_entry_id"?: string | null,"id"?: string,"membership_id"?: string | null,"org_id"?: string,"override"?: boolean,"ticket_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"via"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "checkins_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checkins_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checkins_guest_entry_id_fkey"
      columns: ["guest_entry_id"]
isOneToOne: false
      referencedRelation: "guest_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checkins_membership_id_fkey"
      columns: ["membership_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checkins_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checkins_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"comments": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"entity": string,"entity_id": string,"file_ids": (string)[],"id": string,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"created_by"?: string | null,"entity": string,"entity_id": string,"file_ids"?: (string)[],"id"?: string,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"entity"?: string,"entity_id"?: string,"file_ids"?: (string)[],"id"?: string,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "comments_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"contact_notes": {
                  Row: {
                    "body": string,"contact_id": string,"created_at": string,"created_by": string | null,"id": string,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"contact_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "body"?: string,"contact_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "contact_notes_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contact_notes_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"contacts": {
                  Row: {
                    "birthday": string | null,"city": string | null,"company": string | null,"country": string | null,"created_at": string,"created_by": string | null,"custom": NonNullable<Json>,"custom_search": string | null,"deleted_at": string | null,"deleted_by": string | null,"email": string | null,"email_confirmed_at": string | null,"first_name": string | null,"id": string,"language": string | null,"last_name": string | null,"member_code": string | null,"org_id": string,"phone": string | null,"postal_code": string | null,"street": string | null,"tags": (string)[],"unsubscribed_at": string | null,"updated_at": string,"updated_by": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "birthday"?: string | null,"city"?: string | null,"company"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"custom_search"?: never,"deleted_at"?: string | null,"deleted_by"?: string | null,"email"?: string | null,"email_confirmed_at"?: string | null,"first_name"?: string | null,"id"?: string,"language"?: string | null,"last_name"?: string | null,"member_code"?: string | null,"org_id": string,"phone"?: string | null,"postal_code"?: string | null,"street"?: string | null,"tags"?: (string)[],"unsubscribed_at"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "birthday"?: string | null,"city"?: string | null,"company"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"custom_search"?: never,"deleted_at"?: string | null,"deleted_by"?: string | null,"email"?: string | null,"email_confirmed_at"?: string | null,"first_name"?: string | null,"id"?: string,"language"?: string | null,"last_name"?: string | null,"member_code"?: string | null,"org_id"?: string,"phone"?: string | null,"postal_code"?: string | null,"street"?: string | null,"tags"?: (string)[],"unsubscribed_at"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "contacts_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"course_attendance": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"org_id": string,"participant_id": string,"present": boolean,"session_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id": string,"participant_id": string,"present": boolean,"session_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id"?: string,"participant_id"?: string,"present"?: boolean,"session_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "course_attendance_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_attendance_participant_id_fkey"
      columns: ["participant_id"]
isOneToOne: false
      referencedRelation: "course_participants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_attendance_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "course_sessions"
      referencedColumns: ["id"]
    }
                  ]
                },"course_participants": {
                  Row: {
                    "contact_id": string,"course_id": string,"created_at": string,"created_by": string | null,"id": string,"note": string | null,"org_id": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_id": string,"course_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"org_id": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "contact_id"?: string,"course_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"org_id"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "course_participants_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_participants_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_participants_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"course_sessions": {
                  Row: {
                    "cancelled": boolean,"course_id": string,"created_at": string,"created_by": string | null,"ends_at": string,"id": string,"location_id": string | null,"note": string | null,"org_id": string,"starts_at": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled"?: boolean,"course_id": string,"created_at"?: string,"created_by"?: string | null,"ends_at": string,"id"?: string,"location_id"?: string | null,"note"?: string | null,"org_id": string,"starts_at": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cancelled"?: boolean,"course_id"?: string,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string,"id"?: string,"location_id"?: string | null,"note"?: string | null,"org_id"?: string,"starts_at"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "course_sessions_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_sessions_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_sessions_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"courses": {
                  Row: {
                    "capacity": number | null,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"description": string | null,"id": string,"instructor": string | null,"location_id": string | null,"org_id": string,"title": string,"track_attendance": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity"?: number | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"id"?: string,"instructor"?: string | null,"location_id"?: string | null,"org_id": string,"title": string,"track_attendance"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "capacity"?: number | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"id"?: string,"instructor"?: string | null,"location_id"?: string | null,"org_id"?: string,"title"?: string,"track_attendance"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "courses_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "courses_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"custom_fields": {
                  Row: {
                    "created_at": string,"created_by": string | null,"entity": string,"id": string,"key": string,"label": string,"option_colors": NonNullable<Json>,"options": (string)[],"org_id": string,"position": number,"required": boolean,"type": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"entity": string,"id"?: string,"key": string,"label": string,"option_colors"?: NonNullable<Json>,"options"?: (string)[],"org_id": string,"position"?: number,"required"?: boolean,"type": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"entity"?: string,"id"?: string,"key"?: string,"label"?: string,"option_colors"?: NonNullable<Json>,"options"?: (string)[],"org_id"?: string,"position"?: number,"required"?: boolean,"type"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "custom_fields_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"document_items": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"document_id": string,"id": string,"org_id": string,"position": number,"quantity": number,"tax_rate": number,"title": string,"unit": string,"unit_price": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"document_id": string,"id"?: string,"org_id": string,"position": number,"quantity"?: number,"tax_rate"?: number,"title": string,"unit": string,"unit_price": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"document_id"?: string,"id"?: string,"org_id"?: string,"position"?: number,"quantity"?: number,"tax_rate"?: number,"title"?: string,"unit"?: string,"unit_price"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_items_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_items_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"documents": {
                  Row: {
                    "cancelled_at": string | null,"contact_id": string | null,"created_at": string,"created_by": string | null,"currency": string,"due_date": string | null,"gross_total": number,"id": string,"intro": string | null,"issue_date": string | null,"issued_at": string | null,"kind": string,"net_total": number,"notes": string | null,"number": string | null,"org_id": string,"outro": string | null,"paid_at": string | null,"prices_gross": boolean,"recipient_address": string | null,"recipient_email": string | null,"recipient_name": string | null,"recipient_vat_id": string | null,"seller": Json | null,"service_from": string | null,"service_to": string | null,"source_id": string | null,"status": string,"tax_mode": string,"tax_total": number,"title": string | null,"updated_at": string,"updated_by": string | null,"valid_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"due_date"?: string | null,"gross_total"?: number,"id"?: string,"intro"?: string | null,"issue_date"?: string | null,"issued_at"?: string | null,"kind": string,"net_total"?: number,"notes"?: string | null,"number"?: string | null,"org_id": string,"outro"?: string | null,"paid_at"?: string | null,"prices_gross"?: boolean,"recipient_address"?: string | null,"recipient_email"?: string | null,"recipient_name"?: string | null,"recipient_vat_id"?: string | null,"seller"?: Json | null,"service_from"?: string | null,"service_to"?: string | null,"source_id"?: string | null,"status"?: string,"tax_mode"?: string,"tax_total"?: number,"title"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"valid_until"?: string | null
                  }
                  Update: {
                    "cancelled_at"?: string | null,"contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"due_date"?: string | null,"gross_total"?: number,"id"?: string,"intro"?: string | null,"issue_date"?: string | null,"issued_at"?: string | null,"kind"?: string,"net_total"?: number,"notes"?: string | null,"number"?: string | null,"org_id"?: string,"outro"?: string | null,"paid_at"?: string | null,"prices_gross"?: boolean,"recipient_address"?: string | null,"recipient_email"?: string | null,"recipient_name"?: string | null,"recipient_vat_id"?: string | null,"seller"?: Json | null,"service_from"?: string | null,"service_to"?: string | null,"source_id"?: string | null,"status"?: string,"tax_mode"?: string,"tax_total"?: number,"title"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"valid_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_source_id_fkey"
      columns: ["source_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    }
                  ]
                },"email_automations": {
                  Row: {
                    "active": boolean,"body": string,"created_at": string,"created_by": string | null,"delay_minutes": number,"event_type": string,"format": string,"id": string,"migrated_at": string | null,"name": string,"org_id": string,"subject": string,"updated_at": string,"updated_by": string | null,"workflow_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"body": string,"created_at"?: string,"created_by"?: string | null,"delay_minutes"?: number,"event_type": string,"format"?: string,"id"?: string,"migrated_at"?: string | null,"name": string,"org_id": string,"subject": string,"updated_at"?: string,"updated_by"?: string | null,"workflow_id"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"body"?: string,"created_at"?: string,"created_by"?: string | null,"delay_minutes"?: number,"event_type"?: string,"format"?: string,"id"?: string,"migrated_at"?: string | null,"name"?: string,"org_id"?: string,"subject"?: string,"updated_at"?: string,"updated_by"?: string | null,"workflow_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_automations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_automations_workflow_id_fkey"
      columns: ["workflow_id"]
isOneToOne: false
      referencedRelation: "workflows"
      referencedColumns: ["id"]
    }
                  ]
                },"email_campaigns": {
                  Row: {
                    "audience": NonNullable<Json>,"body": string,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"format": string,"id": string,"name": string,"org_id": string,"recipients": number,"send_at": string | null,"status": string,"subject": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "audience"?: NonNullable<Json>,"body"?: string,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"format"?: string,"id"?: string,"name": string,"org_id": string,"recipients"?: number,"send_at"?: string | null,"status"?: string,"subject"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "audience"?: NonNullable<Json>,"body"?: string,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"format"?: string,"id"?: string,"name"?: string,"org_id"?: string,"recipients"?: number,"send_at"?: string | null,"status"?: string,"subject"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_campaigns_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"email_log": {
                  Row: {
                    "created_at": string,"entity": string | null,"entity_id": string | null,"error": string | null,"id": string,"kind": string,"org_id": string,"status": string,"subject": string,"to_email": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"entity"?: string | null,"entity_id"?: string | null,"error"?: string | null,"id"?: string,"kind": string,"org_id": string,"status": string,"subject"?: string,"to_email": string
                  }
                  Update: {
                    "created_at"?: string,"entity"?: string | null,"entity_id"?: string | null,"error"?: string | null,"id"?: string,"kind"?: string,"org_id"?: string,"status"?: string,"subject"?: string,"to_email"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_log_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"email_sends": {
                  Row: {
                    "automation_id": string | null,"campaign_id": string | null,"claimed_at": string | null,"contact_id": string | null,"created_at": string,"delivery": string | null,"delivery_at": string | null,"error": string | null,"id": string,"org_id": string,"send_after": string,"sent_at": string | null,"status": string,"to_email": string,"vars": NonNullable<Json>,"workflow_id": string | null,"workflow_node": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "automation_id"?: string | null,"campaign_id"?: string | null,"claimed_at"?: string | null,"contact_id"?: string | null,"created_at"?: string,"delivery"?: string | null,"delivery_at"?: string | null,"error"?: string | null,"id"?: string,"org_id": string,"send_after"?: string,"sent_at"?: string | null,"status"?: string,"to_email": string,"vars"?: NonNullable<Json>,"workflow_id"?: string | null,"workflow_node"?: string | null
                  }
                  Update: {
                    "automation_id"?: string | null,"campaign_id"?: string | null,"claimed_at"?: string | null,"contact_id"?: string | null,"created_at"?: string,"delivery"?: string | null,"delivery_at"?: string | null,"error"?: string | null,"id"?: string,"org_id"?: string,"send_after"?: string,"sent_at"?: string | null,"status"?: string,"to_email"?: string,"vars"?: NonNullable<Json>,"workflow_id"?: string | null,"workflow_node"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_sends_automation_id_fkey"
      columns: ["automation_id"]
isOneToOne: false
      referencedRelation: "email_automations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_sends_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "email_campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_sends_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_sends_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_sends_workflow_id_fkey"
      columns: ["workflow_id"]
isOneToOne: false
      referencedRelation: "workflows"
      referencedColumns: ["id"]
    }
                  ]
                },"email_templates": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"format": string,"id": string,"is_default": boolean,"name": string,"org_id": string,"subject": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"created_by"?: string | null,"format"?: string,"id"?: string,"is_default"?: boolean,"name": string,"org_id": string,"subject": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"format"?: string,"id"?: string,"is_default"?: boolean,"name"?: string,"org_id"?: string,"subject"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_templates_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"employee_private": {
                  Row: {
                    "bic": string | null,"birthday": string | null,"city": string | null,"country": string | null,"created_at": string,"created_by": string | null,"emergency_contact": string | null,"employee_id": string,"health_insurance": string | null,"iban": string | null,"id": string,"nationality": string | null,"org_id": string,"postal_code": string | null,"social_security_no": string | null,"street": string | null,"tax_class": string | null,"tax_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bic"?: string | null,"birthday"?: string | null,"city"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"emergency_contact"?: string | null,"employee_id": string,"health_insurance"?: string | null,"iban"?: string | null,"id"?: string,"nationality"?: string | null,"org_id": string,"postal_code"?: string | null,"social_security_no"?: string | null,"street"?: string | null,"tax_class"?: string | null,"tax_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "bic"?: string | null,"birthday"?: string | null,"city"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"emergency_contact"?: string | null,"employee_id"?: string,"health_insurance"?: string | null,"iban"?: string | null,"id"?: string,"nationality"?: string | null,"org_id"?: string,"postal_code"?: string | null,"social_security_no"?: string | null,"street"?: string | null,"tax_class"?: string | null,"tax_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "employee_private_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: true
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employee_private_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"employees": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"department": string | null,"email": string | null,"employment_type": string,"ends_on": string | null,"hourly_rate_cents": number | null,"id": string,"job_title": string | null,"manager_id": string | null,"monthly_salary_cents": number | null,"name": string,"notes": string | null,"org_id": string,"pay_type": string,"phone": string | null,"staff_id": string | null,"starts_on": string | null,"updated_at": string,"updated_by": string | null,"user_id": string | null,"vacation_days": number | null,"weekly_hours": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"department"?: string | null,"email"?: string | null,"employment_type"?: string,"ends_on"?: string | null,"hourly_rate_cents"?: number | null,"id"?: string,"job_title"?: string | null,"manager_id"?: string | null,"monthly_salary_cents"?: number | null,"name": string,"notes"?: string | null,"org_id": string,"pay_type"?: string,"phone"?: string | null,"staff_id"?: string | null,"starts_on"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string | null,"vacation_days"?: number | null,"weekly_hours"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"department"?: string | null,"email"?: string | null,"employment_type"?: string,"ends_on"?: string | null,"hourly_rate_cents"?: number | null,"id"?: string,"job_title"?: string | null,"manager_id"?: string | null,"monthly_salary_cents"?: number | null,"name"?: string,"notes"?: string | null,"org_id"?: string,"pay_type"?: string,"phone"?: string | null,"staff_id"?: string | null,"starts_on"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string | null,"vacation_days"?: number | null,"weekly_hours"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "employees_manager_id_fkey"
      columns: ["manager_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_staff_id_fkey"
      columns: ["staff_id"]
isOneToOne: false
      referencedRelation: "staff"
      referencedColumns: ["id"]
    }
                  ]
                },"event_access": {
                  Row: {
                    "can_details": boolean,"can_guests": boolean,"can_image": boolean,"can_lineup": boolean,"can_stats": boolean,"contact_id": string,"created_at": string,"created_by": string | null,"event_id": string,"guest_list_id": string | null,"id": string,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "can_details"?: boolean,"can_guests"?: boolean,"can_image"?: boolean,"can_lineup"?: boolean,"can_stats"?: boolean,"contact_id": string,"created_at"?: string,"created_by"?: string | null,"event_id": string,"guest_list_id"?: string | null,"id"?: string,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "can_details"?: boolean,"can_guests"?: boolean,"can_image"?: boolean,"can_lineup"?: boolean,"can_stats"?: boolean,"contact_id"?: string,"created_at"?: string,"created_by"?: string | null,"event_id"?: string,"guest_list_id"?: string | null,"id"?: string,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_access_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_access_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_access_guest_list_id_fkey"
      columns: ["guest_list_id"]
isOneToOne: false
      referencedRelation: "guest_lists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_access_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"event_deliveries": {
                  Row: {
                    "attempts": number,"channel": string | null,"created_at": string,"delivered_at": string | null,"event_id": number,"id": number,"last_error": string | null,"next_attempt_at": string,"org_id": string | null,"status": string,"subscription_id": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"channel"?: string | null,"created_at"?: string,"delivered_at"?: string | null,"event_id": number,"id"?: never,"last_error"?: string | null,"next_attempt_at"?: string,"org_id"?: string | null,"status"?: string,"subscription_id"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"channel"?: string | null,"created_at"?: string,"delivered_at"?: string | null,"event_id"?: number,"id"?: never,"last_error"?: string | null,"next_attempt_at"?: string,"org_id"?: string | null,"status"?: string,"subscription_id"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_deliveries_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "hub_events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_deliveries_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_deliveries_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "event_subscriptions"
      referencedColumns: ["id"]
    }
                  ]
                },"event_slots": {
                  Row: {
                    "artist_id": string | null,"created_at": string,"created_by": string | null,"ends_at": string | null,"event_id": string,"id": string,"notes": string | null,"org_id": string,"public": boolean,"stage": string | null,"starts_at": string,"title": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "artist_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"event_id": string,"id"?: string,"notes"?: string | null,"org_id": string,"public"?: boolean,"stage"?: string | null,"starts_at": string,"title"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "artist_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"event_id"?: string,"id"?: string,"notes"?: string | null,"org_id"?: string,"public"?: boolean,"stage"?: string | null,"starts_at"?: string,"title"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_slots_artist_id_fkey"
      columns: ["artist_id"]
isOneToOne: false
      referencedRelation: "artists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_slots_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_slots_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"event_subscriptions": {
                  Row: {
                    "active": boolean,"channel": string,"config": NonNullable<Json>,"created_at": string,"created_by": string | null,"event_types": (string)[],"id": string,"name": string,"org_id": string,"secret_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"channel": string,"config"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"event_types"?: (string)[],"id"?: string,"name": string,"org_id": string,"secret_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"channel"?: string,"config"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"event_types"?: (string)[],"id"?: string,"name"?: string,"org_id"?: string,"secret_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_subscriptions_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"event_types": {
                  Row: {
                    "active": boolean,"color": string | null,"created_at": string,"created_by": string | null,"id": string,"name": string,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"color"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"color"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_types_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"event_waitlist": {
                  Row: {
                    "created_at": string,"created_by": string | null,"email": string,"event_id": string,"id": string,"name": string,"offered_until": string | null,"org_id": string,"quantity": number,"status": string,"token": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"email": string,"event_id": string,"id"?: string,"name": string,"offered_until"?: string | null,"org_id": string,"quantity"?: number,"status"?: string,"token"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"email"?: string,"event_id"?: string,"id"?: string,"name"?: string,"offered_until"?: string | null,"org_id"?: string,"quantity"?: number,"status"?: string,"token"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_waitlist_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_waitlist_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "capacity": number | null,"created_at": string,"created_by": string | null,"custom": NonNullable<Json>,"deleted_at": string | null,"deleted_by": string | null,"description": string | null,"door": NonNullable<Json>,"email_template_id": string | null,"ends_at": string | null,"event_type_id": string | null,"id": string,"image_path": string | null,"links": NonNullable<Json>,"listed": boolean,"location_id": string | null,"max_tickets_per_order": number,"members_only": boolean,"org_id": string,"published_at": string | null,"series_id": string | null,"show_code_field": boolean,"show_lineup": boolean,"show_times": boolean,"slug": string,"starts_at": string,"status": string,"ticket_names": string,"title": string,"unlisted": boolean,"updated_at": string,"updated_by": string | null,"venue_address": string | null,"venue_name": string | null,"waitlist": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity"?: number | null,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"door"?: NonNullable<Json>,"email_template_id"?: string | null,"ends_at"?: string | null,"event_type_id"?: string | null,"id"?: string,"image_path"?: string | null,"links"?: NonNullable<Json>,"listed"?: boolean,"location_id"?: string | null,"max_tickets_per_order"?: number,"members_only"?: boolean,"org_id": string,"published_at"?: string | null,"series_id"?: string | null,"show_code_field"?: boolean,"show_lineup"?: boolean,"show_times"?: boolean,"slug": string,"starts_at": string,"status"?: string,"ticket_names"?: string,"title": string,"unlisted"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"venue_address"?: string | null,"venue_name"?: string | null,"waitlist"?: boolean
                  }
                  Update: {
                    "capacity"?: number | null,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"door"?: NonNullable<Json>,"email_template_id"?: string | null,"ends_at"?: string | null,"event_type_id"?: string | null,"id"?: string,"image_path"?: string | null,"links"?: NonNullable<Json>,"listed"?: boolean,"location_id"?: string | null,"max_tickets_per_order"?: number,"members_only"?: boolean,"org_id"?: string,"published_at"?: string | null,"series_id"?: string | null,"show_code_field"?: boolean,"show_lineup"?: boolean,"show_times"?: boolean,"slug"?: string,"starts_at"?: string,"status"?: string,"ticket_names"?: string,"title"?: string,"unlisted"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"venue_address"?: string | null,"venue_name"?: string | null,"waitlist"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_email_template_fk"
      columns: ["email_template_id","org_id"]
isOneToOne: false
      referencedRelation: "email_templates"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "events_event_type"
      columns: ["event_type_id","org_id"]
isOneToOne: false
      referencedRelation: "event_types"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "events_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_org_id_fkey1"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"files": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"entity": string | null,"entity_id": string | null,"folder": string | null,"id": string,"meta": NonNullable<Json>,"mime": string,"name": string,"org_id": string,"path": string,"size": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"entity"?: string | null,"entity_id"?: string | null,"folder"?: string | null,"id"?: string,"meta"?: NonNullable<Json>,"mime"?: string,"name": string,"org_id": string,"path": string,"size"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"entity"?: string | null,"entity_id"?: string | null,"folder"?: string | null,"id"?: string,"meta"?: NonNullable<Json>,"mime"?: string,"name"?: string,"org_id"?: string,"path"?: string,"size"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "files_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"form_links": {
                  Row: {
                    "contact_id": string | null,"created_at": string,"created_by": string | null,"email": string | null,"expires_at": string,"first_name": string | null,"form_id": string,"id": string,"last_name": string | null,"org_id": string,"submission_id": string | null,"token": string,"updated_at": string,"updated_by": string | null,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"expires_at"?: string,"first_name"?: string | null,"form_id": string,"id"?: string,"last_name"?: string | null,"org_id": string,"submission_id"?: string | null,"token"?: string,"updated_at"?: string,"updated_by"?: string | null,"used_at"?: string | null
                  }
                  Update: {
                    "contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"expires_at"?: string,"first_name"?: string | null,"form_id"?: string,"id"?: string,"last_name"?: string | null,"org_id"?: string,"submission_id"?: string | null,"token"?: string,"updated_at"?: string,"updated_by"?: string | null,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "form_invites_form_id_fkey"
      columns: ["form_id"]
isOneToOne: false
      referencedRelation: "forms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "form_invites_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "form_invites_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: false
      referencedRelation: "form_submissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "form_links_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    }
                  ]
                },"form_submissions": {
                  Row: {
                    "confirm_token": string | null,"confirmed_at": string | null,"contact_id": string | null,"created_at": string,"created_by": string | null,"data": NonNullable<Json>,"email": string | null,"form_id": string,"id": string,"membership_id": string | null,"org_id": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "confirm_token"?: string | null,"confirmed_at"?: string | null,"contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"data": NonNullable<Json>,"email"?: string | null,"form_id": string,"id"?: string,"membership_id"?: string | null,"org_id": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "confirm_token"?: string | null,"confirmed_at"?: string | null,"contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"data"?: NonNullable<Json>,"email"?: string | null,"form_id"?: string,"id"?: string,"membership_id"?: string | null,"org_id"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "form_submissions_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "form_submissions_form_id_fkey"
      columns: ["form_id"]
isOneToOne: false
      referencedRelation: "forms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "form_submissions_membership_id_fkey"
      columns: ["membership_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "form_submissions_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"forms": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"elements": NonNullable<Json>,"id": string,"intro": string | null,"org_id": string,"purpose": string,"settings": NonNullable<Json>,"slug": string,"status": string,"success_text": string | null,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"elements"?: NonNullable<Json>,"id"?: string,"intro"?: string | null,"org_id": string,"purpose"?: string,"settings"?: NonNullable<Json>,"slug": string,"status"?: string,"success_text"?: string | null,"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"elements"?: NonNullable<Json>,"id"?: string,"intro"?: string | null,"org_id"?: string,"purpose"?: string,"settings"?: NonNullable<Json>,"slug"?: string,"status"?: string,"success_text"?: string | null,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "forms_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"guest_checkins": {
                  Row: {
                    "checked_in_at": string,"checked_in_by": string | null,"created_at": string,"created_by": string | null,"entry_id": string,"event_id": string,"id": string,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_in_at"?: string,"checked_in_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"entry_id": string,"event_id": string,"id"?: string,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "checked_in_at"?: string,"checked_in_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"entry_id"?: string,"event_id"?: string,"id"?: string,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "guest_checkins_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "guest_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guest_checkins_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guest_checkins_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"guest_entries": {
                  Row: {
                    "added_via": string,"created_at": string,"created_by": string | null,"email": string | null,"id": string,"list_id": string,"name": string,"note": string | null,"org_id": string,"submitted_by": string | null,"ticket_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "added_via"?: string,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"list_id": string,"name": string,"note"?: string | null,"org_id": string,"submitted_by"?: string | null,"ticket_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "added_via"?: string,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"list_id"?: string,"name"?: string,"note"?: string | null,"org_id"?: string,"submitted_by"?: string | null,"ticket_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "guest_entries_list_id_fkey"
      columns: ["list_id"]
isOneToOne: false
      referencedRelation: "guest_lists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guest_entries_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guest_entries_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"guest_lists": {
                  Row: {
                    "artist_id": string | null,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"door_price": number,"event_id": string | null,"id": string,"is_default": boolean,"link_closes_at": string | null,"link_enabled": boolean,"link_token": string | null,"name": string,"notes": string | null,"org_id": string,"owner_name": string | null,"per_submission": number,"quota": number | null,"ticket_type_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "artist_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"door_price"?: number,"event_id"?: string | null,"id"?: string,"is_default"?: boolean,"link_closes_at"?: string | null,"link_enabled"?: boolean,"link_token"?: string | null,"name": string,"notes"?: string | null,"org_id": string,"owner_name"?: string | null,"per_submission"?: number,"quota"?: number | null,"ticket_type_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "artist_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"door_price"?: number,"event_id"?: string | null,"id"?: string,"is_default"?: boolean,"link_closes_at"?: string | null,"link_enabled"?: boolean,"link_token"?: string | null,"name"?: string,"notes"?: string | null,"org_id"?: string,"owner_name"?: string | null,"per_submission"?: number,"quota"?: number | null,"ticket_type_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "guest_lists_artist_id_fkey"
      columns: ["artist_id"]
isOneToOne: false
      referencedRelation: "artists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guest_lists_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guest_lists_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guest_lists_ticket_type_id_fkey"
      columns: ["ticket_type_id"]
isOneToOne: false
      referencedRelation: "ticket_types"
      referencedColumns: ["id"]
    }
                  ]
                },"hub_events": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"id": number,"org_id": string | null,"payload": NonNullable<Json>,"routed_at": string | null,"subject_id": string | null,"subject_table": string | null,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"id"?: never,"org_id"?: string | null,"payload"?: NonNullable<Json>,"routed_at"?: string | null,"subject_id"?: string | null,"subject_table"?: string | null,"type": string
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"id"?: never,"org_id"?: string | null,"payload"?: NonNullable<Json>,"routed_at"?: string | null,"subject_id"?: string | null,"subject_table"?: string | null,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"integration_events": {
                  Row: {
                    "attempts": number,"error": string | null,"external_id": string,"id": number,"locked_at": string | null,"org_id": string | null,"payload": NonNullable<Json>,"processed_at": string | null,"provider": string,"received_at": string,"type": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"error"?: string | null,"external_id": string,"id"?: never,"locked_at"?: string | null,"org_id"?: string | null,"payload": NonNullable<Json>,"processed_at"?: string | null,"provider": string,"received_at"?: string,"type"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"error"?: string | null,"external_id"?: string,"id"?: never,"locked_at"?: string | null,"org_id"?: string | null,"payload"?: NonNullable<Json>,"processed_at"?: string | null,"provider"?: string,"received_at"?: string,"type"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "integration_events_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"invites": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"created_at": string,"created_by": string | null,"email": string,"expires_at": string,"id": string,"org_id": string,"role_id": string,"token_hash": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"email": string,"expires_at"?: string,"id"?: string,"org_id": string,"role_id": string,"token_hash": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string,"expires_at"?: string,"id"?: string,"org_id"?: string,"role_id"?: string,"token_hash"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invites_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invites_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    }
                  ]
                },"letter_templates": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"fields": NonNullable<Json>,"id": string,"letterhead": boolean,"locale": string,"name": string,"org_id": string | null,"sign": boolean,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"fields"?: NonNullable<Json>,"id"?: string,"letterhead"?: boolean,"locale"?: string,"name": string,"org_id"?: string | null,"sign"?: boolean,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"fields"?: NonNullable<Json>,"id"?: string,"letterhead"?: boolean,"locale"?: string,"name"?: string,"org_id"?: string | null,"sign"?: boolean,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "letter_templates_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"locations": {
                  Row: {
                    "address": string | null,"capacity": number | null,"created_at": string,"created_by": string | null,"id": string,"name": string,"notes": string | null,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"capacity"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"notes"?: string | null,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"capacity"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"notes"?: string | null,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "locations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"mcp_connections": {
                  Row: {
                    "access": string,"client_id": string,"client_name": string,"created_at": string,"created_by": string | null,"id": string,"last_used_at": string | null,"org_id": string,"updated_at": string,"updated_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "access"?: string,"client_id": string,"client_name"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"last_used_at"?: string | null,"org_id": string,"updated_at"?: string,"updated_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "access"?: string,"client_id"?: string,"client_name"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"last_used_at"?: string | null,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mcp_connections_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"member_dues": {
                  Row: {
                    "amount_cents": number,"created_at": string,"created_by": string | null,"description": string,"due_on": string,"failed_at": string | null,"id": string,"kind": string,"membership_id": string,"org_id": string,"paid_on": string | null,"period_start": string | null,"reminded_at": string | null,"reminders": number,"run_id": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"created_at"?: string,"created_by"?: string | null,"description": string,"due_on": string,"failed_at"?: string | null,"id"?: string,"kind": string,"membership_id": string,"org_id": string,"paid_on"?: string | null,"period_start"?: string | null,"reminded_at"?: string | null,"reminders"?: number,"run_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"created_at"?: string,"created_by"?: string | null,"description"?: string,"due_on"?: string,"failed_at"?: string | null,"id"?: string,"kind"?: string,"membership_id"?: string,"org_id"?: string,"paid_on"?: string | null,"period_start"?: string | null,"reminded_at"?: string | null,"reminders"?: number,"run_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "member_dues_membership_id_fkey"
      columns: ["membership_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "member_dues_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "member_dues_run"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "sepa_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"member_settings": {
                  Row: {
                    "bic": string | null,"card_label": string,"created_at": string,"created_by": string | null,"creditor_id": string | null,"creditor_name": string | null,"due_day": number,"iban": string | null,"id": string,"number_format": string,"number_start": number,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bic"?: string | null,"card_label"?: string,"created_at"?: string,"created_by"?: string | null,"creditor_id"?: string | null,"creditor_name"?: string | null,"due_day"?: number,"iban"?: string | null,"id"?: string,"number_format"?: string,"number_start"?: number,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "bic"?: string | null,"card_label"?: string,"created_at"?: string,"created_by"?: string | null,"creditor_id"?: string | null,"creditor_name"?: string | null,"due_day"?: number,"iban"?: string | null,"id"?: string,"number_format"?: string,"number_start"?: number,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "member_settings_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"membership_types": {
                  Row: {
                    "active": boolean,"additional": boolean,"assign_roles": (string)[] | null,"created_at": string,"created_by": string | null,"entry_fee_cents": number,"fee_cents": number,"fee_is_minimum": boolean,"id": string,"interval": string,"name": string,"notice_months": number,"once_per_person": boolean,"org_id": string,"prorate": boolean,"prorate_by": string,"self_service": boolean,"term_months": number | null,"updated_at": string,"updated_by": string | null,"visit_event_types": (string)[] | null,"visit_limit": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"additional"?: boolean,"assign_roles"?: (string)[] | null,"created_at"?: string,"created_by"?: string | null,"entry_fee_cents"?: number,"fee_cents"?: number,"fee_is_minimum"?: boolean,"id"?: string,"interval"?: string,"name": string,"notice_months"?: number,"once_per_person"?: boolean,"org_id": string,"prorate"?: boolean,"prorate_by"?: string,"self_service"?: boolean,"term_months"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"visit_event_types"?: (string)[] | null,"visit_limit"?: number | null
                  }
                  Update: {
                    "active"?: boolean,"additional"?: boolean,"assign_roles"?: (string)[] | null,"created_at"?: string,"created_by"?: string | null,"entry_fee_cents"?: number,"fee_cents"?: number,"fee_is_minimum"?: boolean,"id"?: string,"interval"?: string,"name"?: string,"notice_months"?: number,"once_per_person"?: boolean,"org_id"?: string,"prorate"?: boolean,"prorate_by"?: string,"self_service"?: boolean,"term_months"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"visit_event_types"?: (string)[] | null,"visit_limit"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "membership_types_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"memberships": {
                  Row: {
                    "account_holder": string | null,"bic": string | null,"contact_id": string,"created_at": string,"created_by": string | null,"custom": NonNullable<Json>,"deleted_at": string | null,"deleted_by": string | null,"ends_on": string | null,"fee_cents": number | null,"fee_free_until": string | null,"fee_interval": string | null,"has_mandate": boolean | null,"iban": string | null,"id": string,"mandate_ref": string | null,"mandate_signed_on": string | null,"member_no": string | null,"meta": NonNullable<Json>,"note": string | null,"number": number | null,"org_id": string,"pause_reason": string | null,"paused_from": string | null,"paused_until": string | null,"payment_method": string | null,"starts_on": string,"type_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_holder"?: string | null,"bic"?: string | null,"contact_id": string,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"ends_on"?: string | null,"fee_cents"?: number | null,"fee_free_until"?: string | null,"fee_interval"?: string | null,"has_mandate"?: never,"iban"?: string | null,"id"?: string,"mandate_ref"?: string | null,"mandate_signed_on"?: string | null,"member_no"?: string | null,"meta"?: NonNullable<Json>,"note"?: string | null,"number"?: number | null,"org_id": string,"pause_reason"?: string | null,"paused_from"?: string | null,"paused_until"?: string | null,"payment_method"?: string | null,"starts_on"?: string,"type_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "account_holder"?: string | null,"bic"?: string | null,"contact_id"?: string,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"ends_on"?: string | null,"fee_cents"?: number | null,"fee_free_until"?: string | null,"fee_interval"?: string | null,"has_mandate"?: never,"iban"?: string | null,"id"?: string,"mandate_ref"?: string | null,"mandate_signed_on"?: string | null,"member_no"?: string | null,"meta"?: NonNullable<Json>,"note"?: string | null,"number"?: number | null,"org_id"?: string,"pause_reason"?: string | null,"paused_from"?: string | null,"paused_until"?: string | null,"payment_method"?: string | null,"starts_on"?: string,"type_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "memberships_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "memberships_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "memberships_type_id_fkey"
      columns: ["type_id"]
isOneToOne: false
      referencedRelation: "membership_types"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_preferences": {
                  Row: {
                    "channel": string,"enabled": boolean,"event_type": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel": string,"enabled": boolean,"event_type": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "channel"?: string,"enabled"?: boolean,"event_type"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notifications": {
                  Row: {
                    "created_at": string,"event_id": number,"id": number,"org_id": string | null,"read_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_id": number,"id"?: never,"org_id"?: string | null,"read_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"event_id"?: number,"id"?: never,"org_id"?: string | null,"read_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "hub_events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"number_ranges": {
                  Row: {
                    "created_at": string,"created_by": string | null,"format": string,"id": string,"kind": string,"next_number": number,"org_id": string,"updated_at": string,"updated_by": string | null,"year": number | null,"yearly_reset": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"format": string,"id"?: string,"kind": string,"next_number"?: number,"org_id": string,"updated_at"?: string,"updated_by"?: string | null,"year"?: number | null,"yearly_reset"?: boolean
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"format"?: string,"id"?: string,"kind"?: string,"next_number"?: number,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"year"?: number | null,"yearly_reset"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "number_ranges_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"org_ai_keys": {
                  Row: {
                    "created_at": string,"created_by": string | null,"hint": string,"id": string,"models": NonNullable<Json>,"org_id": string,"provider": string,"secret_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"hint"?: string,"id"?: string,"models"?: NonNullable<Json>,"org_id": string,"provider": string,"secret_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"hint"?: string,"id"?: string,"models"?: NonNullable<Json>,"org_id"?: string,"provider"?: string,"secret_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_ai_keys_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"org_billing": {
                  Row: {
                    "bank_name": string | null,"bic": string | null,"city": string | null,"country": string,"created_at": string,"created_by": string | null,"email": string | null,"iban": string | null,"id": string,"invoice_intro": string | null,"invoice_outro": string | null,"legal_name": string | null,"org_id": string,"payment_days": number,"phone": string | null,"postal_code": string | null,"quote_days": number,"quote_intro": string | null,"quote_outro": string | null,"register": string | null,"representatives": string | null,"short_invoices": boolean,"street": string | null,"tax_mode": string,"tax_number": string | null,"template": string,"ticket_vat_rate": number,"updated_at": string,"updated_by": string | null,"vat_id": string | null,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bank_name"?: string | null,"bic"?: string | null,"city"?: string | null,"country"?: string,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"iban"?: string | null,"id"?: string,"invoice_intro"?: string | null,"invoice_outro"?: string | null,"legal_name"?: string | null,"org_id": string,"payment_days"?: number,"phone"?: string | null,"postal_code"?: string | null,"quote_days"?: number,"quote_intro"?: string | null,"quote_outro"?: string | null,"register"?: string | null,"representatives"?: string | null,"short_invoices"?: boolean,"street"?: string | null,"tax_mode"?: string,"tax_number"?: string | null,"template"?: string,"ticket_vat_rate"?: number,"updated_at"?: string,"updated_by"?: string | null,"vat_id"?: string | null,"website"?: string | null
                  }
                  Update: {
                    "bank_name"?: string | null,"bic"?: string | null,"city"?: string | null,"country"?: string,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"iban"?: string | null,"id"?: string,"invoice_intro"?: string | null,"invoice_outro"?: string | null,"legal_name"?: string | null,"org_id"?: string,"payment_days"?: number,"phone"?: string | null,"postal_code"?: string | null,"quote_days"?: number,"quote_intro"?: string | null,"quote_outro"?: string | null,"register"?: string | null,"representatives"?: string | null,"short_invoices"?: boolean,"street"?: string | null,"tax_mode"?: string,"tax_number"?: string | null,"template"?: string,"ticket_vat_rate"?: number,"updated_at"?: string,"updated_by"?: string | null,"vat_id"?: string | null,"website"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_billing_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"org_domains": {
                  Row: {
                    "active_at": string | null,"checked_at": string | null,"created_at": string,"created_by": string | null,"domain": string,"id": string,"org_id": string,"problem": string | null,"records": NonNullable<Json>,"redirects": (string)[],"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active_at"?: string | null,"checked_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"domain": string,"id"?: string,"org_id": string,"problem"?: string | null,"records"?: NonNullable<Json>,"redirects"?: (string)[],"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active_at"?: string | null,"checked_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"domain"?: string,"id"?: string,"org_id"?: string,"problem"?: string | null,"records"?: NonNullable<Json>,"redirects"?: (string)[],"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_domains_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"org_integrations": {
                  Row: {
                    "config": NonNullable<Json>,"created_at": string,"created_by": string | null,"expires_at": string | null,"id": string,"last_error": string | null,"org_id": string,"provider": string,"secret_id": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "config"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"last_error"?: string | null,"org_id": string,"provider": string,"secret_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "config"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"last_error"?: string | null,"org_id"?: string,"provider"?: string,"secret_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_integrations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"org_members": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"org_id": string,"role_id": string,"updated_at": string,"updated_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id": string,"role_id": string,"updated_at"?: string,"updated_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id"?: string,"role_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_members_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "org_members_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    }
                  ]
                },"org_modules": {
                  Row: {
                    "created_at": string,"created_by": string | null,"granted_by": string | null,"id": string,"module_key": string,"org_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"granted_by"?: string | null,"id"?: string,"module_key": string,"org_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"granted_by"?: string | null,"id"?: string,"module_key"?: string,"org_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_modules_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "org_subscriptions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "org_modules_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"org_sites": {
                  Row: {
                    "blocks": NonNullable<Json>,"created_at": string,"created_by": string | null,"css": string | null,"draft": Json | null,"event_html": string | null,"footer_html": string | null,"header_html": string | null,"home_html": string | null,"home_mode": string,"id": string,"imprint": string | null,"org_id": string,"portal_html": string | null,"privacy": string | null,"published_at": string | null,"tagline": string | null,"theme": NonNullable<Json>,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "blocks"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"css"?: string | null,"draft"?: Json | null,"event_html"?: string | null,"footer_html"?: string | null,"header_html"?: string | null,"home_html"?: string | null,"home_mode"?: string,"id"?: string,"imprint"?: string | null,"org_id": string,"portal_html"?: string | null,"privacy"?: string | null,"published_at"?: string | null,"tagline"?: string | null,"theme"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "blocks"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"css"?: string | null,"draft"?: Json | null,"event_html"?: string | null,"footer_html"?: string | null,"header_html"?: string | null,"home_html"?: string | null,"home_mode"?: string,"id"?: string,"imprint"?: string | null,"org_id"?: string,"portal_html"?: string | null,"privacy"?: string | null,"published_at"?: string | null,"tagline"?: string | null,"theme"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_sites_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"org_subscriptions": {
                  Row: {
                    "cancel_at_period_end": boolean,"created_at": string,"created_by": string | null,"current_period_end": string | null,"current_period_start": string | null,"id": string,"org_id": string,"plan_id": string,"status": string,"stripe_subscription_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_at_period_end"?: boolean,"created_at"?: string,"created_by"?: string | null,"current_period_end"?: string | null,"current_period_start"?: string | null,"id"?: string,"org_id": string,"plan_id": string,"status": string,"stripe_subscription_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cancel_at_period_end"?: boolean,"created_at"?: string,"created_by"?: string | null,"current_period_end"?: string | null,"current_period_start"?: string | null,"id"?: string,"org_id"?: string,"plan_id"?: string,"status"?: string,"stripe_subscription_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_subscriptions_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "org_subscriptions_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["id"]
    }
                  ]
                },"orgs": {
                  Row: {
                    "allow_ai": boolean,"billing_exempt": boolean,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"logo_path": string | null,"name": string,"settings": NonNullable<Json>,"signature_path": string | null,"site_domain": string | null,"slug": string,"stripe_customer_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_ai"?: boolean,"billing_exempt"?: boolean,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"logo_path"?: string | null,"name": string,"settings"?: NonNullable<Json>,"signature_path"?: string | null,"site_domain"?: string | null,"slug": string,"stripe_customer_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "allow_ai"?: boolean,"billing_exempt"?: boolean,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"logo_path"?: string | null,"name"?: string,"settings"?: NonNullable<Json>,"signature_path"?: string | null,"site_domain"?: string | null,"slug"?: string,"stripe_customer_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"pay_order_items": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string,"id": string,"metadata": NonNullable<Json>,"order_id": string,"org_id": string,"quantity": number,"refunded_quantity": number,"source_id": string | null,"unit_amount": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description": string,"id"?: string,"metadata"?: NonNullable<Json>,"order_id": string,"org_id": string,"quantity": number,"refunded_quantity"?: number,"source_id"?: string | null,"unit_amount": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"order_id"?: string,"org_id"?: string,"quantity"?: number,"refunded_quantity"?: number,"source_id"?: string | null,"unit_amount"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pay_order_items_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "pay_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pay_order_items_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"pay_orders": {
                  Row: {
                    "amount_total": number,"application_fee": number,"created_at": string,"created_by": string | null,"currency": string,"customer_email": string | null,"customer_name": string | null,"expires_at": string | null,"fulfil_claimed_at": string | null,"fulfilled_at": string | null,"id": string,"metadata": NonNullable<Json>,"org_id": string,"paid_at": string | null,"provider": string | null,"source_id": string | null,"source_module": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_total": number,"application_fee"?: number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"customer_email"?: string | null,"customer_name"?: string | null,"expires_at"?: string | null,"fulfil_claimed_at"?: string | null,"fulfilled_at"?: string | null,"id"?: string,"metadata"?: NonNullable<Json>,"org_id": string,"paid_at"?: string | null,"provider"?: string | null,"source_id"?: string | null,"source_module": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount_total"?: number,"application_fee"?: number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"customer_email"?: string | null,"customer_name"?: string | null,"expires_at"?: string | null,"fulfil_claimed_at"?: string | null,"fulfilled_at"?: string | null,"id"?: string,"metadata"?: NonNullable<Json>,"org_id"?: string,"paid_at"?: string | null,"provider"?: string | null,"source_id"?: string | null,"source_module"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pay_orders_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"pay_payments": {
                  Row: {
                    "amount": number,"application_fee": number,"created_at": string,"created_by": string | null,"fee_collected": boolean,"id": string,"order_id": string,"org_id": string,"provider": string,"provider_payment_ref": string | null,"provider_ref": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"application_fee"?: number,"created_at"?: string,"created_by"?: string | null,"fee_collected"?: boolean,"id"?: string,"order_id": string,"org_id": string,"provider": string,"provider_payment_ref"?: string | null,"provider_ref": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"application_fee"?: number,"created_at"?: string,"created_by"?: string | null,"fee_collected"?: boolean,"id"?: string,"order_id"?: string,"org_id"?: string,"provider"?: string,"provider_payment_ref"?: string | null,"provider_ref"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pay_payments_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "pay_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pay_payments_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"pay_refunds": {
                  Row: {
                    "amount": number,"created_at": string,"created_by": string | null,"id": string,"org_id": string,"payment_id": string,"provider_ref": string | null,"reason": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id": string,"payment_id": string,"provider_ref"?: string | null,"reason"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id"?: string,"payment_id"?: string,"provider_ref"?: string | null,"reason"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pay_refunds_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pay_refunds_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "pay_payments"
      referencedColumns: ["id"]
    }
                  ]
                },"plans": {
                  Row: {
                    "active": boolean,"created_at": string,"created_by": string | null,"currency": string,"description": NonNullable<Json>,"id": string,"included": NonNullable<Json>,"interval": string,"key": string,"modules": (string)[],"name": NonNullable<Json>,"overage": NonNullable<Json>,"plan_group": string | null,"position": number,"price_cents": number,"sales_fee": Json | null,"stripe_meter_prices": NonNullable<Json>,"stripe_price_id": string | null,"stripe_product_id": string | null,"trial_days": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"description"?: NonNullable<Json>,"id"?: string,"included"?: NonNullable<Json>,"interval"?: string,"key": string,"modules"?: (string)[],"name": NonNullable<Json>,"overage"?: NonNullable<Json>,"plan_group"?: string | null,"position"?: number,"price_cents"?: number,"sales_fee"?: Json | null,"stripe_meter_prices"?: NonNullable<Json>,"stripe_price_id"?: string | null,"stripe_product_id"?: string | null,"trial_days"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"description"?: NonNullable<Json>,"id"?: string,"included"?: NonNullable<Json>,"interval"?: string,"key"?: string,"modules"?: (string)[],"name"?: NonNullable<Json>,"overage"?: NonNullable<Json>,"plan_group"?: string | null,"position"?: number,"price_cents"?: number,"sales_fee"?: Json | null,"stripe_meter_prices"?: NonNullable<Json>,"stripe_price_id"?: string | null,"stripe_product_id"?: string | null,"trial_days"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"platform_admins": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"updated_at": string,"updated_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"updated_at"?: string,"updated_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_settings": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"key": string,"updated_at": string,"updated_by": string | null,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"key": string,"updated_at"?: string,"updated_by"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"key"?: string,"updated_at"?: string,"updated_by"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"portal_tokens": {
                  Row: {
                    "contact_id": string,"created_at": string,"expires_at": string,"id": string,"kind": string,"last_seen_at": string | null,"org_id": string,"token_hash": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_id": string,"created_at"?: string,"expires_at": string,"id"?: string,"kind": string,"last_seen_at"?: string | null,"org_id": string,"token_hash": string,"used_at"?: string | null
                  }
                  Update: {
                    "contact_id"?: string,"created_at"?: string,"expires_at"?: string,"id"?: string,"kind"?: string,"last_seen_at"?: string | null,"org_id"?: string,"token_hash"?: string,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "portal_tokens_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "portal_tokens_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"positions": {
                  Row: {
                    "color": string | null,"created_at": string,"created_by": string | null,"id": string,"location_id": string | null,"name": string,"needed": number,"org_id": string,"position": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"location_id"?: string | null,"name": string,"needed"?: number,"org_id": string,"position"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "color"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"location_id"?: string | null,"name"?: string,"needed"?: number,"org_id"?: string,"position"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "positions_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "positions_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"product_tracks": {
                  Row: {
                    "buyable": boolean,"claimed_at": string | null,"created_at": string,"created_by": string | null,"duration_seconds": number | null,"error": string | null,"formats": NonNullable<Json>,"id": string,"master_key": string,"master_name": string,"master_size": number | null,"org_id": string,"position": number,"product_id": string,"status": string,"stream": boolean,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "buyable"?: boolean,"claimed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"duration_seconds"?: number | null,"error"?: string | null,"formats"?: NonNullable<Json>,"id"?: string,"master_key": string,"master_name": string,"master_size"?: number | null,"org_id": string,"position"?: number,"product_id": string,"status"?: string,"stream"?: boolean,"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "buyable"?: boolean,"claimed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"duration_seconds"?: number | null,"error"?: string | null,"formats"?: NonNullable<Json>,"id"?: string,"master_key"?: string,"master_name"?: string,"master_size"?: number | null,"org_id"?: string,"position"?: number,"product_id"?: string,"status"?: string,"stream"?: boolean,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_tracks_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_tracks_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_variants": {
                  Row: {
                    "active": boolean,"created_at": string,"created_by": string | null,"digital": boolean,"id": string,"image_path": string | null,"name": string,"name_your_price": boolean | null,"option_values": (string)[] | null,"org_id": string,"position": number,"price_cents": number | null,"product_id": string,"stock": number | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"digital"?: boolean,"id"?: string,"image_path"?: string | null,"name": string,"name_your_price"?: boolean | null,"option_values"?: (string)[] | null,"org_id": string,"position"?: number,"price_cents"?: number | null,"product_id": string,"stock"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"digital"?: boolean,"id"?: string,"image_path"?: string | null,"name"?: string,"name_your_price"?: boolean | null,"option_values"?: (string)[] | null,"org_id"?: string,"position"?: number,"price_cents"?: number | null,"product_id"?: string,"stock"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_variants_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_variants_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "audio_zips": NonNullable<Json>,"audio_zips_claimed_at": string | null,"category": string | null,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"description": string,"id": string,"images": (string)[],"kind": string,"max_per_order": number,"name": string,"name_your_price": boolean,"options": NonNullable<Json>,"org_id": string,"position": number,"price_cents": number,"release_at": string | null,"release_done_at": string | null,"slug": string,"status": string,"stock": number | null,"suggested_cents": number | null,"tax_rate": number,"track_price_cents": number | null,"updated_at": string,"updated_by": string | null,"video_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "audio_zips"?: NonNullable<Json>,"audio_zips_claimed_at"?: string | null,"category"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string,"id"?: string,"images"?: (string)[],"kind"?: string,"max_per_order"?: number,"name": string,"name_your_price"?: boolean,"options"?: NonNullable<Json>,"org_id": string,"position"?: number,"price_cents"?: number,"release_at"?: string | null,"release_done_at"?: string | null,"slug": string,"status"?: string,"stock"?: number | null,"suggested_cents"?: number | null,"tax_rate"?: number,"track_price_cents"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"video_url"?: string | null
                  }
                  Update: {
                    "audio_zips"?: NonNullable<Json>,"audio_zips_claimed_at"?: string | null,"category"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string,"id"?: string,"images"?: (string)[],"kind"?: string,"max_per_order"?: number,"name"?: string,"name_your_price"?: boolean,"options"?: NonNullable<Json>,"org_id"?: string,"position"?: number,"price_cents"?: number,"release_at"?: string | null,"release_done_at"?: string | null,"slug"?: string,"status"?: string,"stock"?: number | null,"suggested_cents"?: number | null,"tax_rate"?: number,"track_price_cents"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"video_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_path": string | null,"created_at": string,"email": string,"full_name": string | null,"id": string,"locale": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_path"?: string | null,"created_at"?: string,"email": string,"full_name"?: string | null,"id": string,"locale"?: string | null
                  }
                  Update: {
                    "avatar_path"?: string | null,"created_at"?: string,"email"?: string,"full_name"?: string | null,"id"?: string,"locale"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"project_links": {
                  Row: {
                    "created_at": string,"created_by": string | null,"entity": string,"entity_id": string,"id": string,"org_id": string,"project_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"entity": string,"entity_id": string,"id"?: string,"org_id": string,"project_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"entity"?: string,"entity_id"?: string,"id"?: string,"org_id"?: string,"project_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_links_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_links_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "color": string,"completed_at": string | null,"created_at": string,"created_by": string | null,"custom": NonNullable<Json>,"deleted_at": string | null,"deleted_by": string | null,"description": string,"end_on": string | null,"id": string,"lead_id": string | null,"name": string,"org_id": string,"position": number,"start_on": string | null,"status_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string,"end_on"?: string | null,"id"?: string,"lead_id"?: string | null,"name": string,"org_id": string,"position"?: number,"start_on"?: string | null,"status_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "color"?: string,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string,"end_on"?: string | null,"id"?: string,"lead_id"?: string | null,"name"?: string,"org_id"?: string,"position"?: number,"start_on"?: string | null,"status_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_status_id_fkey"
      columns: ["status_id"]
isOneToOne: false
      referencedRelation: "task_statuses"
      referencedColumns: ["id"]
    }
                  ]
                },"rental_contacts": {
                  Row: {
                    "contact_id": string,"created_at": string,"created_by": string | null,"id": string,"org_id": string,"rental_id": string,"role": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id": string,"rental_id": string,"role"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "contact_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id"?: string,"rental_id"?: string,"role"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rental_contacts_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rental_contacts_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rental_contacts_rental_id_fkey"
      columns: ["rental_id"]
isOneToOne: false
      referencedRelation: "rentals"
      referencedColumns: ["id"]
    }
                  ]
                },"rental_objects": {
                  Row: {
                    "capacity": number,"created_at": string,"created_by": string | null,"custom": NonNullable<Json>,"deleted_at": string | null,"deleted_by": string | null,"deposit_cents": number | null,"description": string,"family": string,"id": string,"included": boolean,"kind": string,"lendable": boolean,"location_id": string | null,"name": string,"org_id": string,"parent_id": string | null,"position": number,"rentable": boolean,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity"?: number,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"deposit_cents"?: number | null,"description"?: string,"family"?: string,"id"?: string,"included"?: boolean,"kind": string,"lendable"?: boolean,"location_id"?: string | null,"name": string,"org_id": string,"parent_id"?: string | null,"position"?: number,"rentable"?: boolean,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "capacity"?: number,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"deposit_cents"?: number | null,"description"?: string,"family"?: string,"id"?: string,"included"?: boolean,"kind"?: string,"lendable"?: boolean,"location_id"?: string | null,"name"?: string,"org_id"?: string,"parent_id"?: string | null,"position"?: number,"rentable"?: boolean,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rental_objects_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rental_objects_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rental_objects_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "rental_objects"
      referencedColumns: ["id"]
    }
                  ]
                },"rental_rates": {
                  Row: {
                    "active": boolean,"created_at": string,"created_by": string | null,"deposit_cents": number | null,"id": string,"min_units": number,"name": string,"notice_months": number | null,"object_id": string,"org_id": string,"position": number,"price_cents": number,"renew_months": number | null,"term_months": number | null,"unit": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"deposit_cents"?: number | null,"id"?: string,"min_units"?: number,"name": string,"notice_months"?: number | null,"object_id": string,"org_id": string,"position"?: number,"price_cents"?: number,"renew_months"?: number | null,"term_months"?: number | null,"unit": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"deposit_cents"?: number | null,"id"?: string,"min_units"?: number,"name"?: string,"notice_months"?: number | null,"object_id"?: string,"org_id"?: string,"position"?: number,"price_cents"?: number,"renew_months"?: number | null,"term_months"?: number | null,"unit"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rental_rates_object_id_fkey"
      columns: ["object_id"]
isOneToOne: false
      referencedRelation: "rental_objects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rental_rates_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"rentals": {
                  Row: {
                    "created_at": string,"created_by": string | null,"custom": NonNullable<Json>,"deleted_at": string | null,"deleted_by": string | null,"deposit_back_at": string | null,"deposit_cents": number | null,"ends_at": string | null,"id": string,"note": string,"notice_at": string | null,"notice_months": number | null,"object_id": string,"org_id": string,"parent_id": string | null,"price_cents": number | null,"rate_id": string | null,"renew_months": number | null,"starts_at": string,"status": string,"unit": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"deposit_back_at"?: string | null,"deposit_cents"?: number | null,"ends_at"?: string | null,"id"?: string,"note"?: string,"notice_at"?: string | null,"notice_months"?: number | null,"object_id": string,"org_id": string,"parent_id"?: string | null,"price_cents"?: number | null,"rate_id"?: string | null,"renew_months"?: number | null,"starts_at": string,"status"?: string,"unit"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"deposit_back_at"?: string | null,"deposit_cents"?: number | null,"ends_at"?: string | null,"id"?: string,"note"?: string,"notice_at"?: string | null,"notice_months"?: number | null,"object_id"?: string,"org_id"?: string,"parent_id"?: string | null,"price_cents"?: number | null,"rate_id"?: string | null,"renew_months"?: number | null,"starts_at"?: string,"status"?: string,"unit"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rentals_object_id_fkey"
      columns: ["object_id"]
isOneToOne: false
      referencedRelation: "rental_objects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rentals_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rentals_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "rentals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rentals_rate_id_fkey"
      columns: ["rate_id"]
isOneToOne: false
      referencedRelation: "rental_rates"
      referencedColumns: ["id"]
    }
                  ]
                },"roles": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"is_owner": boolean,"name": NonNullable<Json>,"org_id": string | null,"permissions": (string)[],"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"is_owner"?: boolean,"name": NonNullable<Json>,"org_id"?: string | null,"permissions"?: (string)[],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"is_owner"?: boolean,"name"?: NonNullable<Json>,"org_id"?: string | null,"permissions"?: (string)[],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "roles_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"sepa_runs": {
                  Row: {
                    "collection_on": string,"count": number,"created_at": string,"created_by": string | null,"id": string,"message_id": string,"org_id": string,"status": string,"total_cents": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "collection_on": string,"count"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"message_id"?: string,"org_id": string,"status"?: string,"total_cents"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "collection_on"?: string,"count"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"message_id"?: string,"org_id"?: string,"status"?: string,"total_cents"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "sepa_runs_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"shift_assignments": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"org_id": string,"shift_id": string,"staff_id": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id": string,"shift_id": string,"staff_id": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id"?: string,"shift_id"?: string,"staff_id"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shift_assignments_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shift_assignments_shift_id_fkey"
      columns: ["shift_id"]
isOneToOne: false
      referencedRelation: "shifts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shift_assignments_staff_id_fkey"
      columns: ["staff_id"]
isOneToOne: false
      referencedRelation: "staff"
      referencedColumns: ["id"]
    }
                  ]
                },"shift_series": {
                  Row: {
                    "created_at": string,"created_by": string | null,"default_staff": (string)[],"end_date": string | null,"end_time": string,"every_weeks": number,"generated_until": string | null,"id": string,"location_id": string | null,"name": string | null,"needed": number,"org_id": string,"position_id": string | null,"start_date": string,"start_time": string,"updated_at": string,"updated_by": string | null,"weekdays": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"default_staff"?: (string)[],"end_date"?: string | null,"end_time": string,"every_weeks"?: number,"generated_until"?: string | null,"id"?: string,"location_id"?: string | null,"name"?: string | null,"needed"?: number,"org_id": string,"position_id"?: string | null,"start_date": string,"start_time": string,"updated_at"?: string,"updated_by"?: string | null,"weekdays": (number)[]
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"default_staff"?: (string)[],"end_date"?: string | null,"end_time"?: string,"every_weeks"?: number,"generated_until"?: string | null,"id"?: string,"location_id"?: string | null,"name"?: string | null,"needed"?: number,"org_id"?: string,"position_id"?: string | null,"start_date"?: string,"start_time"?: string,"updated_at"?: string,"updated_by"?: string | null,"weekdays"?: (number)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "shift_series_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shift_series_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shift_series_position_id_fkey"
      columns: ["position_id"]
isOneToOne: false
      referencedRelation: "positions"
      referencedColumns: ["id"]
    }
                  ]
                },"shifts": {
                  Row: {
                    "created_at": string,"created_by": string | null,"ends_at": string,"event_id": string | null,"id": string,"location_id": string | null,"needed": number,"notes": string | null,"open": boolean,"org_id": string,"position_id": string | null,"series_id": string | null,"starts_at": string,"title": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"ends_at": string,"event_id"?: string | null,"id"?: string,"location_id"?: string | null,"needed"?: number,"notes"?: string | null,"open"?: boolean,"org_id": string,"position_id"?: string | null,"series_id"?: string | null,"starts_at": string,"title"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"ends_at"?: string,"event_id"?: string | null,"id"?: string,"location_id"?: string | null,"needed"?: number,"notes"?: string | null,"open"?: boolean,"org_id"?: string,"position_id"?: string | null,"series_id"?: string | null,"starts_at"?: string,"title"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shifts_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shifts_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shifts_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shifts_position_id_fkey"
      columns: ["position_id"]
isOneToOne: false
      referencedRelation: "positions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shifts_series_id_fkey"
      columns: ["series_id"]
isOneToOne: false
      referencedRelation: "shift_series"
      referencedColumns: ["id"]
    }
                  ]
                },"shop_orders": {
                  Row: {
                    "cancelled_at": string | null,"city": string | null,"company": string | null,"completed_at": string | null,"contact_id": string | null,"country": string | null,"created_at": string,"created_by": string | null,"delivery": string,"id": string,"invoice_error": string | null,"invoice_id": string | null,"name": string,"note": string | null,"number": number,"order_id": string,"org_id": string,"payment": string,"phone": string | null,"placed_at": string | null,"postal_code": string | null,"shipped_at": string | null,"shipping_cents": number,"shipping_name": string | null,"status": string,"street": string | null,"token": string,"tracking": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"city"?: string | null,"company"?: string | null,"completed_at"?: string | null,"contact_id"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery": string,"id"?: string,"invoice_error"?: string | null,"invoice_id"?: string | null,"name": string,"note"?: string | null,"number": number,"order_id": string,"org_id": string,"payment": string,"phone"?: string | null,"placed_at"?: string | null,"postal_code"?: string | null,"shipped_at"?: string | null,"shipping_cents"?: number,"shipping_name"?: string | null,"status"?: string,"street"?: string | null,"token"?: string,"tracking"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cancelled_at"?: string | null,"city"?: string | null,"company"?: string | null,"completed_at"?: string | null,"contact_id"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery"?: string,"id"?: string,"invoice_error"?: string | null,"invoice_id"?: string | null,"name"?: string,"note"?: string | null,"number"?: number,"order_id"?: string,"org_id"?: string,"payment"?: string,"phone"?: string | null,"placed_at"?: string | null,"postal_code"?: string | null,"shipped_at"?: string | null,"shipping_cents"?: number,"shipping_name"?: string | null,"status"?: string,"street"?: string | null,"token"?: string,"tracking"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shop_orders_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shop_orders_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shop_orders_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "pay_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shop_orders_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"shop_settings": {
                  Row: {
                    "auto_invoice": boolean,"created_at": string,"created_by": string | null,"id": string,"intro": string | null,"mails": NonNullable<Json>,"org_id": string,"pay_on_pickup": boolean,"pay_online": boolean,"pay_transfer": boolean,"pickup": boolean,"pickup_text": string | null,"shipping": boolean,"shipping_rates": NonNullable<Json>,"terms": string | null,"title": string | null,"transfer_days": number,"updated_at": string,"updated_by": string | null,"withdrawal": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_invoice"?: boolean,"created_at"?: string,"created_by"?: string | null,"id"?: string,"intro"?: string | null,"mails"?: NonNullable<Json>,"org_id": string,"pay_on_pickup"?: boolean,"pay_online"?: boolean,"pay_transfer"?: boolean,"pickup"?: boolean,"pickup_text"?: string | null,"shipping"?: boolean,"shipping_rates"?: NonNullable<Json>,"terms"?: string | null,"title"?: string | null,"transfer_days"?: number,"updated_at"?: string,"updated_by"?: string | null,"withdrawal"?: string | null
                  }
                  Update: {
                    "auto_invoice"?: boolean,"created_at"?: string,"created_by"?: string | null,"id"?: string,"intro"?: string | null,"mails"?: NonNullable<Json>,"org_id"?: string,"pay_on_pickup"?: boolean,"pay_online"?: boolean,"pay_transfer"?: boolean,"pickup"?: boolean,"pickup_text"?: string | null,"shipping"?: boolean,"shipping_rates"?: NonNullable<Json>,"terms"?: string | null,"title"?: string | null,"transfer_days"?: number,"updated_at"?: string,"updated_by"?: string | null,"withdrawal"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shop_settings_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"soft_delete_tables": {
                  Row: {
                    "org_column": string,"perm": string | null,"purge_days": number,"table_name": unknown
                  }
                  ComputedFields: never
                  Insert: {
                    "org_column"?: string,"perm"?: string | null,"purge_days"?: number,"table_name": unknown
                  }
                  Update: {
                    "org_column"?: string,"perm"?: string | null,"purge_days"?: number,"table_name"?: unknown
                  }
                  Relationships: [
                    
                  ]
                },"staff": {
                  Row: {
                    "active": boolean,"color": string | null,"contact_id": string | null,"created_at": string,"created_by": string | null,"email": string | null,"id": string,"link_token": string | null,"name": string,"org_id": string,"phone": string | null,"position_ids": (string)[],"role_label": string | null,"target_hours": number | null,"updated_at": string,"updated_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"color"?: string | null,"contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"link_token"?: string | null,"name": string,"org_id": string,"phone"?: string | null,"position_ids"?: (string)[],"role_label"?: string | null,"target_hours"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "active"?: boolean,"color"?: string | null,"contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"link_token"?: string | null,"name"?: string,"org_id"?: string,"phone"?: string | null,"position_ids"?: (string)[],"role_label"?: string | null,"target_hours"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_moves": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"note": string | null,"org_id": string,"product_id": string,"quantity": number,"reason": string,"updated_at": string,"updated_by": string | null,"variant_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"org_id": string,"product_id": string,"quantity": number,"reason": string,"updated_at"?: string,"updated_by"?: string | null,"variant_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"org_id"?: string,"product_id"?: string,"quantity"?: number,"reason"?: string,"updated_at"?: string,"updated_by"?: string | null,"variant_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_moves_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_moves_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_moves_variant_id_fkey"
      columns: ["variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["id"]
    }
                  ]
                },"task_assignees": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"org_id": string,"task_id": string,"updated_at": string,"updated_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id": string,"task_id": string,"updated_at"?: string,"updated_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id"?: string,"task_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_assignees_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_assignees_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"task_statuses": {
                  Row: {
                    "color": string,"created_at": string,"created_by": string | null,"id": string,"is_done": boolean,"name": string,"org_id": string,"position": number,"scope": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_done"?: boolean,"name": string,"org_id": string,"position"?: number,"scope"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "color"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_done"?: boolean,"name"?: string,"org_id"?: string,"position"?: number,"scope"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_statuses_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"tasks": {
                  Row: {
                    "checklist": NonNullable<Json>,"completed_at": string | null,"created_at": string,"created_by": string | null,"custom": NonNullable<Json>,"deleted_at": string | null,"deleted_by": string | null,"description": string,"due_on": string | null,"id": string,"org_id": string,"position": number,"project_id": string | null,"start_on": string | null,"status_id": string,"tags": (string)[],"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "checklist"?: NonNullable<Json>,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string,"due_on"?: string | null,"id"?: string,"org_id": string,"position"?: number,"project_id"?: string | null,"start_on"?: string | null,"status_id": string,"tags"?: (string)[],"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "checklist"?: NonNullable<Json>,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"custom"?: NonNullable<Json>,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string,"due_on"?: string | null,"id"?: string,"org_id"?: string,"position"?: number,"project_id"?: string | null,"start_on"?: string | null,"status_id"?: string,"tags"?: (string)[],"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tasks_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_status_id_fkey"
      columns: ["status_id"]
isOneToOne: false
      referencedRelation: "task_statuses"
      referencedColumns: ["id"]
    }
                  ]
                },"ticket_codes": {
                  Row: {
                    "active": boolean,"code": string,"created_at": string,"created_by": string | null,"event_id": string,"id": string,"kind": string,"max_uses": number | null,"org_id": string,"type_ids": (string)[],"updated_at": string,"updated_by": string | null,"valid_from": string | null,"valid_until": string | null,"value": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"code": string,"created_at"?: string,"created_by"?: string | null,"event_id": string,"id"?: string,"kind": string,"max_uses"?: number | null,"org_id": string,"type_ids"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"valid_from"?: string | null,"valid_until"?: string | null,"value"?: number
                  }
                  Update: {
                    "active"?: boolean,"code"?: string,"created_at"?: string,"created_by"?: string | null,"event_id"?: string,"id"?: string,"kind"?: string,"max_uses"?: number | null,"org_id"?: string,"type_ids"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"valid_from"?: string | null,"valid_until"?: string | null,"value"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "ticket_codes_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ticket_codes_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"ticket_tiers": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string,"org_id": string,"position": number,"price": number,"quota": number | null,"sales_end": string | null,"type_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"org_id": string,"position"?: number,"price": number,"quota"?: number | null,"sales_end"?: string | null,"type_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"org_id"?: string,"position"?: number,"price"?: number,"quota"?: number | null,"sales_end"?: string | null,"type_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ticket_tiers_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ticket_tiers_type_id_fkey"
      columns: ["type_id"]
isOneToOne: false
      referencedRelation: "ticket_types"
      referencedColumns: ["id"]
    }
                  ]
                },"ticket_types": {
                  Row: {
                    "active": boolean,"created_at": string,"created_by": string | null,"currency": string,"description": string | null,"event_id": string,"for_members": boolean,"guest_list_id": string | null,"hidden": boolean,"id": string,"member_types": (string)[] | null,"members_only": boolean,"name": string,"org_id": string,"position": number,"price": number,"quota": number | null,"sales_end": string | null,"sales_start": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"description"?: string | null,"event_id": string,"for_members"?: boolean,"guest_list_id"?: string | null,"hidden"?: boolean,"id"?: string,"member_types"?: (string)[] | null,"members_only"?: boolean,"name": string,"org_id": string,"position"?: number,"price": number,"quota"?: number | null,"sales_end"?: string | null,"sales_start"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"description"?: string | null,"event_id"?: string,"for_members"?: boolean,"guest_list_id"?: string | null,"hidden"?: boolean,"id"?: string,"member_types"?: (string)[] | null,"members_only"?: boolean,"name"?: string,"org_id"?: string,"position"?: number,"price"?: number,"quota"?: number | null,"sales_end"?: string | null,"sales_start"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ticket_types_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ticket_types_guest_list_id_fkey"
      columns: ["guest_list_id"]
isOneToOne: true
      referencedRelation: "guest_lists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ticket_types_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"tickets": {
                  Row: {
                    "checked_in_at": string | null,"checked_in_by": string | null,"code": string,"code_id": string | null,"contact_id": string | null,"created_at": string,"created_by": string | null,"event_id": string,"expires_at": string | null,"guest_entry_id": string | null,"holder_name": string | null,"id": string,"order_id": string,"org_id": string,"price": number | null,"status": string,"tier_id": string | null,"type_id": string,"updated_at": string,"updated_by": string | null,"ticket_live": boolean | null
                  }
                  ComputedFields: "ticket_live"
                  Insert: {
                    "checked_in_at"?: string | null,"checked_in_by"?: string | null,"code": string,"code_id"?: string | null,"contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"event_id": string,"expires_at"?: string | null,"guest_entry_id"?: string | null,"holder_name"?: string | null,"id"?: string,"order_id": string,"org_id": string,"price"?: number | null,"status"?: string,"tier_id"?: string | null,"type_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "checked_in_at"?: string | null,"checked_in_by"?: string | null,"code"?: string,"code_id"?: string | null,"contact_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"event_id"?: string,"expires_at"?: string | null,"guest_entry_id"?: string | null,"holder_name"?: string | null,"id"?: string,"order_id"?: string,"org_id"?: string,"price"?: number | null,"status"?: string,"tier_id"?: string | null,"type_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tickets_code_id_fkey"
      columns: ["code_id"]
isOneToOne: false
      referencedRelation: "ticket_codes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_guest_entry_id_fkey"
      columns: ["guest_entry_id"]
isOneToOne: false
      referencedRelation: "guest_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "pay_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_tier_id_fkey"
      columns: ["tier_id"]
isOneToOne: false
      referencedRelation: "ticket_tiers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_type_id_fkey"
      columns: ["type_id"]
isOneToOne: false
      referencedRelation: "ticket_types"
      referencedColumns: ["id"]
    }
                  ]
                },"time_entries": {
                  Row: {
                    "approved_at": string | null,"approved_by": string | null,"break_minutes": number | null,"created_at": string,"created_by": string | null,"ended_at": string | null,"id": string,"note": string | null,"org_id": string,"project_id": string | null,"shift_id": string | null,"staff_id": string,"started_at": string,"task_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"break_minutes"?: number | null,"created_at"?: string,"created_by"?: string | null,"ended_at"?: string | null,"id"?: string,"note"?: string | null,"org_id": string,"project_id"?: string | null,"shift_id"?: string | null,"staff_id": string,"started_at": string,"task_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"break_minutes"?: number | null,"created_at"?: string,"created_by"?: string | null,"ended_at"?: string | null,"id"?: string,"note"?: string | null,"org_id"?: string,"project_id"?: string | null,"shift_id"?: string | null,"staff_id"?: string,"started_at"?: string,"task_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "time_entries_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "time_entries_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "time_entries_shift_id_fkey"
      columns: ["shift_id"]
isOneToOne: false
      referencedRelation: "shifts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "time_entries_staff_id_fkey"
      columns: ["staff_id"]
isOneToOne: false
      referencedRelation: "staff"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "time_entries_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_records": {
                  Row: {
                    "at": string,"created_at": string,"created_by": string | null,"id": string,"meter": string,"note": string | null,"org_id": string,"quantity": number,"stripe_reported": number,"updated_at": string,"updated_by": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"meter": string,"note"?: string | null,"org_id": string,"quantity": number,"stripe_reported"?: number,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "at"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"meter"?: string,"note"?: string | null,"org_id"?: string,"quantity"?: number,"stripe_reported"?: number,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_records_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"wiki_page_versions": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"id": string,"org_id": string,"page_id": string,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id": string,"page_id": string,"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id"?: string,"page_id"?: string,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "wiki_page_versions_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wiki_page_versions_page_id_fkey"
      columns: ["page_id"]
isOneToOne: false
      referencedRelation: "wiki_pages"
      referencedColumns: ["id"]
    }
                  ]
                },"wiki_pages": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"icon": string | null,"id": string,"org_id": string,"parent_id": string | null,"position": number,"role_ids": (string)[],"title": string,"updated_at": string,"updated_by": string | null,"visibility": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"icon"?: string | null,"id"?: string,"org_id": string,"parent_id"?: string | null,"position"?: number,"role_ids"?: (string)[],"title": string,"updated_at"?: string,"updated_by"?: string | null,"visibility"?: string | null
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"icon"?: string | null,"id"?: string,"org_id"?: string,"parent_id"?: string | null,"position"?: number,"role_ids"?: (string)[],"title"?: string,"updated_at"?: string,"updated_by"?: string | null,"visibility"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "wiki_pages_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wiki_pages_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "wiki_pages"
      referencedColumns: ["id"]
    }
                  ]
                },"workflow_runs": {
                  Row: {
                    "contact_id": string | null,"context": NonNullable<Json>,"created_at": string,"created_by": string | null,"error": string | null,"event_id": number | null,"id": string,"log": NonNullable<Json>,"node_id": string | null,"org_id": string,"resume_at": string,"status": string,"updated_at": string,"updated_by": string | null,"workflow_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_id"?: string | null,"context"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"event_id"?: number | null,"id"?: string,"log"?: NonNullable<Json>,"node_id"?: string | null,"org_id": string,"resume_at"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"workflow_id": string
                  }
                  Update: {
                    "contact_id"?: string | null,"context"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"event_id"?: number | null,"id"?: string,"log"?: NonNullable<Json>,"node_id"?: string | null,"org_id"?: string,"resume_at"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"workflow_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workflow_runs_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workflow_runs_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "hub_events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workflow_runs_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workflow_runs_workflow_id_fkey"
      columns: ["workflow_id"]
isOneToOne: false
      referencedRelation: "workflows"
      referencedColumns: ["id"]
    }
                  ]
                },"workflows": {
                  Row: {
                    "active": boolean,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"description": string | null,"graph": NonNullable<Json>,"id": string,"name": string,"next_run_at": string | null,"org_id": string,"trigger_type": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"graph"?: NonNullable<Json>,"id"?: string,"name": string,"next_run_at"?: string | null,"org_id": string,"trigger_type"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"graph"?: NonNullable<Json>,"id"?: string,"name"?: string,"next_run_at"?: string | null,"org_id"?: string,"trigger_type"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "workflows_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "email_history": {
                  Row: {
                    "at": string | null,"delivery": string | null,"entity": string | null,"entity_id": string | null,"error": string | null,"id": string | null,"kind": string | null,"org_id": string | null,"source": string | null,"status": string | null,"subject": string | null,"to_email": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "accept_invite":
{ Args: { "p_token": string }; Returns: string
                           },
"accept_my_invite":
{ Args: { "p_invite": string }; Returns: string
                           },
"activate_membership":
{ Args: { "p_order": string }; Returns: string
                           },
"actor":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"actor_via":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"admin_create_org":
{ Args: { "p_name": string,"p_owner": string,"p_slug": string }; Returns: string
                           },
"admin_delete_user":
{ Args: { "p_user": string }; Returns: undefined
                           },
"admin_users":
{ Args: Record<PropertyKey, never>; Returns: {
              "confirmed": boolean,"created_at": string,"email": string,"full_name": string,"id": string,"is_platform_admin": boolean,"last_sign_in_at": string,"org_count": number
            }[]
                           },
"api_key_auth":
{ Args: { "p_hash": string }; Returns: {
              "key_id": string,"modules": (string)[],"org_id": string,"permissions": (string)[]
            }[]
                           },
"api_perm":
{ Args: { "p_org": string,"p_perm": string }; Returns: boolean
                           },
"artist_visible":
{ Args: { "p_artist": string }; Returns: boolean
                           },
"attendance_refs_ok":
{ Args: { "p_org": string,"p_participant": string,"p_session": string }; Returns: boolean
                           },
"audio_due":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"billing_usage":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "fees_collected_cents": number,"fees_open_cents": number,"members": number,"modules": (string)[],"orders": number,"org_id": string,"sales_cents": number,"users": number
            }[]
                           },
"can_assign_type":
{ Args: { "p_org": string,"p_type": string }; Returns: boolean
                           },
"can_see_deleted":
{ Args: { "p_org": string,"p_table": unknown }; Returns: boolean
                           },
"can_write_image":
{ Args: { "p_name": string }; Returns: boolean
                           },
"cancel_invoice":
{ Args: { "p_id": string }; Returns: string
                           },
"candidate_orgs":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"cash_balances":
{ Args: { "p_org": string,"p_until"?: string }; Returns: {
              "account_id": string,"balance_cents": number
            }[]
                           },
"check_in_ticket":
{ Args: { "p_code": string,"p_event": string }; Returns: {
              "checked_in_at": string,"holder_name": string,"result": string,"type_name": string
            }[]
                           },
"claim_audio_track":
{ Args: Record<PropertyKey, never>; Returns: {
              "buyable": boolean,
"claimed_at": string | null,
"created_at": string,
"created_by": string | null,
"duration_seconds": number | null,
"error": string | null,
"formats": NonNullable<Json>,
"id": string,
"master_key": string,
"master_name": string,
"master_size": number | null,
"org_id": string,
"position": number,
"product_id": string,
"status": string,
"stream": boolean,
"title": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "product_tracks"
        isOneToOne: true
        isSetofReturn: false
      } },
"claim_audio_zips":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"claim_email_sends":
{ Args: { "p_limit"?: number }; Returns: {
              "automation_id": string | null,
"campaign_id": string | null,
"claimed_at": string | null,
"contact_id": string | null,
"created_at": string,
"delivery": string | null,
"delivery_at": string | null,
"error": string | null,
"id": string,
"org_id": string,
"send_after": string,
"sent_at": string | null,
"status": string,
"to_email": string,
"vars": NonNullable<Json>,
"workflow_id": string | null,
"workflow_node": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "email_sends"
        isOneToOne: false
        isSetofReturn: true
      } },
"claim_event_deliveries":
{ Args: { "p_limit"?: number }; Returns: number[]
                           },
"claim_unrouted_events":
{ Args: { "p_limit"?: number }; Returns: number[]
                           },
"claim_workflow_runs":
{ Args: { "p_limit"?: number }; Returns: {
              "contact_id": string | null,
"context": NonNullable<Json>,
"created_at": string,
"created_by": string | null,
"error": string | null,
"event_id": number | null,
"id": string,
"log": NonNullable<Json>,
"node_id": string | null,
"org_id": string,
"resume_at": string,
"status": string,
"updated_at": string,
"updated_by": string | null,
"workflow_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "workflow_runs"
        isOneToOne: false
        isSetofReturn: true
      } },
"contact_changes":
{ Args: { "p_contact": string }; Returns: {
              "actor_id": string,"at": string,"new": Json,"old": Json,"via": string
            }[]
                           },
"contact_duplicates":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_org": string }; Returns: {
              "a_id": string,"b_id": string
            }[]
                           },
"contact_refs":
{ Args: { "p_contact": string }; Returns: Json
                           },
"contact_tags":
{ Args: { "p_org": string }; Returns: string[]
                           },
"copy_event":
{ Args: { "p_copy"?: (string)[],"p_event": string,"p_series"?: string,"p_starts": (string)[],"p_status"?: string }; Returns: (string)[]
                           },
"course_fill":
{ Args: { "p_course": string }; Returns: undefined
                           },
"course_refs_ok":
{ Args: { "p_contact": string,"p_course": string,"p_location": string,"p_org": string }; Returns: boolean
                           },
"create_org":
{ Args: { "p_name": string,"p_slug": string }; Returns: string
                           },
"custom_text":
{ Args: { "p": Json }; Returns: string
                           },
"default_module_keys":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"delete_integration":
{ Args: { "p_org": string,"p_provider": string }; Returns: undefined
                           },
"delete_org_ai_key":
{ Args: { "p_org": string,"p_provider": string }; Returns: undefined
                           },
"door_reserve_tickets":
{ Args: { "p_event": string,"p_items": Json,"p_minutes": number,"p_order": string }; Returns: number
                           },
"door_stats":
{ Args: { "p_event": string }; Returns: Json
                           },
"emit_event":
{ Args: { "p_org": string,"p_payload"?: Json,"p_subject_id"?: string,"p_subject_table"?: string,"p_type": string }; Returns: number
                           },
"enable_audit":
{ Args: { "t": unknown }; Returns: undefined
                           },
"enable_soft_delete":
{ Args: { "p_org_column"?: string,"p_perm"?: string,"p_purge_days"?: number,"p_table": unknown }; Returns: undefined
                           },
"event_left":
{ Args: { "p_event": string,"p_token"?: string }; Returns: number
                           },
"event_members_tickets":
{ Args: { "p_event": string }; Returns: boolean
                           },
"event_visible":
{ Args: { "p_event": string }; Returns: boolean
                           },
"events_public":
{ Args: { "p_org": string }; Returns: boolean
                           },
"file_allowed":
{ Args: { "p_entity": string,"p_org": string,"p_perm": string }; Returns: boolean
                           },
"file_org":
{ Args: { "p_name": string }; Returns: string
                           },
"finish_event_delivery":
{ Args: { "p_error"?: string,"p_id": number,"p_ok": boolean }; Returns: undefined
                           },
"format_document_number":
{ Args: { "p_birth"?: string,"p_date": string,"p_format": string,"p_n": number }; Returns: string
                           },
"get_integration_secret":
{ Args: { "p_org": string,"p_provider": string }; Returns: string
                           },
"get_org_ai_key":
{ Args: { "p_org": string,"p_provider": string }; Returns: string
                           },
"get_subscription_secret":
{ Args: { "p_subscription": string }; Returns: string
                           },
"guest_link_add":
{ Args: { "p_email"?: string,"p_names": (string)[],"p_submitted_by": string,"p_token": string }; Returns: {
              "added_via": string,
"created_at": string,
"created_by": string | null,
"email": string | null,
"id": string,
"list_id": string,
"name": string,
"note": string | null,
"org_id": string,
"submitted_by": string | null,
"ticket_id": string | null,
"updated_at": string,
"updated_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "guest_entries"
        isOneToOne: false
        isSetofReturn: true
      } },
"guest_link_info":
{ Args: { "p_token": string }; Returns: {
              "event_title": string,"list_id": string,"list_name": string,"open": boolean,"org_name": string,"per_submission": number,"remaining": number,"starts_at": string
            }[]
                           },
"guest_sync_tickets":
{ Args: { "p_list": string }; Returns: number
                           },
"has_perm":
{ Args: { "p_org": string,"p_perm": string }; Returns: boolean
                           },
"host_moved":
{ Args: { "p_host": string }; Returns: string
                           },
"hr_employee_ok":
{ Args: { "p_employee": string,"p_org": string }; Returns: boolean
                           },
"hr_refs_ok":
{ Args: { "p_manager": string,"p_org": string,"p_staff": string,"p_user": string }; Returns: boolean
                           },
"invite_info":
{ Args: { "p_token": string }; Returns: {
              "email": string,"org_name": string,"role_name": Json,"valid": boolean
            }[]
                           },
"is_member":
{ Args: { "p_org": string }; Returns: boolean
                           },
"is_owner":
{ Args: { "p_org": string }; Returns: boolean
                           },
"is_platform_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"issue_document":
{ Args: { "p_id": string }; Returns: string
                           },
"link_contact_user":
{ Args: { "p_org": string,"p_user": string }; Returns: undefined
                           },
"member_counts":
{ Args: { "p_org": string }; Returns: {
              "active": number,"ended": number,"total": number,"type_id": string
            }[]
                           },
"member_door":
{ Args: { "p_admit"?: boolean,"p_code": string,"p_contact"?: string,"p_event": string,"p_override"?: boolean }; Returns: Json
                           },
"member_door_list":
{ Args: { "p_event": string }; Returns: Json
                           },
"member_door_rows":
{ Args: { "p_contact"?: string,"p_event": string,"p_org": string }; Returns: Json[]
                           },
"member_door_search":
{ Args: { "p_event": string,"p_q": string }; Returns: {
              "active_type": string,"contact_id": string,"member_no": string,"name": string,"tags": (string)[]
            }[]
                           },
"member_orgs":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"members_with_perm":
{ Args: { "p_org": string,"p_perm": string }; Returns: string[]
                           },
"membership_bank":
{ Args: { "p_ids": (string)[] }; Returns: {
              "account_holder": string,"bic": string,"iban": string,"id": string
            }[]
                           },
"merge_contacts":
{ Args: { "p_drop": string,"p_keep": string,"p_note"?: string,"p_take"?: (string)[] }; Returns: string
                           },
"migrate_email_automation":
{ Args: { "p_automation": string,"p_graph": Json,"p_node": string,"p_template": Json }; Returns: string
                           },
"migrate_shop_mails":
{ Args: { "p_mails": Json,"p_org": string,"p_templates": Json }; Returns: number
                           },
"module_enabled":
{ Args: { "p_key": string,"p_org": string }; Returns: boolean
                           },
"module_orgs":
{ Args: { "p_key": string }; Returns: string[]
                           },
"my_invites":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string,"org_name": string,"role_name": Json
            }[]
                           },
"my_staff_id":
{ Args: { "p_org": string }; Returns: string
                           },
"new_member_code":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"number_range_module":
{ Args: { "p_kind": string }; Returns: string
                           },
"offer_waitlist":
{ Args: Record<PropertyKey, never>; Returns: {
              "email": string,"event_id": string,"id": string,"name": string,"offered_until": string,"quantity": number,"token": string
            }[]
                           },
"org_alive":
{ Args: { "p_org": string }; Returns: boolean
                           },
"perm_orgs":
{ Args: { "p_perm": string }; Returns: string[]
                           },
"project_changes":
{ Args: { "p_id": string }; Returns: {
              "action": string,"actor_id": string,"at": string,"new": Json,"old": Json,"row_id": string,"table_name": string,"via": string
            }[]
                           },
"public_form":
{ Args: { "p_org": string,"p_slug": string }; Returns: Json
                           },
"public_site":
{ Args: { "p_org": string }; Returns: Json
                           },
"purge_deleted":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"purge_portal_tokens":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"rate_hit":
{ Args: { "p_key": string,"p_limit": number }; Returns: boolean
                           },
"record_changes":
{ Args: { "p_id": string,"p_table": string }; Returns: {
              "action": string,"actor_id": string,"at": string,"new": Json,"old": Json,"via": string
            }[]
                           },
"refund_activation":
{ Args: { "p_order": string }; Returns: undefined
                           },
"renew_rentals":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"rental_payload":
{ Args: { "p_rental": string }; Returns: Json
                           },
"report_can":
{ Args: { "p_module": string,"p_org": string }; Returns: boolean
                           },
"report_kpis":
{ Args: { "p_from": string,"p_org": string,"p_to": string }; Returns: Json
                           },
"request_api_key":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,
"created_by": string | null,
"expires_at": string | null,
"id": string,
"key_hash": string,
"last_used_at": string | null,
"name": string,
"org_id": string,
"permissions": (string)[],
"prefix": string,
"revoked_at": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "api_keys"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_org":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"reserve_member_no":
{ Args: { "p_contact": string,"p_day": string,"p_org": string }; Returns: string
                           },
"reserve_tickets":
{ Args: { "p_code"?: string,"p_event": string,"p_items": Json,"p_member"?: boolean,"p_minutes": number,"p_order": string,"p_waitlist"?: string }; Returns: {
              "checked_in_at": string | null,
"checked_in_by": string | null,
"code": string,
"code_id": string | null,
"contact_id": string | null,
"created_at": string,
"created_by": string | null,
"event_id": string,
"expires_at": string | null,
"guest_entry_id": string | null,
"holder_name": string | null,
"id": string,
"order_id": string,
"org_id": string,
"price": number | null,
"status": string,
"tier_id": string | null,
"type_id": string,
"updated_at": string,
"updated_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "tickets"
        isOneToOne: false
        isSetofReturn: true
      } },
"reset_member_code":
{ Args: { "p_contact": string }; Returns: string
                           },
"restore_deleted":
{ Args: { "p_id": string,"p_table": unknown }; Returns: boolean
                           },
"save_integration":
{ Args: { "p_config": Json,"p_expires_at"?: string,"p_org": string,"p_provider": string,"p_secret"?: string,"p_status"?: string }; Returns: string
                           },
"save_org_ai_key":
{ Args: { "p_hint": string,"p_key": string,"p_models": Json,"p_org": string,"p_provider": string }; Returns: undefined
                           },
"schedule_worker":
{ Args: { "p_secret"?: string,"p_url": string }; Returns: string
                           },
"seed_org":
{ Args: { "p_name": string,"p_owner": string,"p_slug": string }; Returns: string
                           },
"seed_task_statuses":
{ Args: { "p_org": string }; Returns: undefined
                           },
"set_subscription_secret":
{ Args: { "p_secret": string,"p_subscription": string }; Returns: undefined
                           },
"shares_org":
{ Args: { "p_user": string }; Returns: boolean
                           },
"shift_self":
{ Args: { "p_action": string,"p_shift": string,"p_token"?: string }; Returns: string
                           },
"shop_catalog":
{ Args: { "p_org": string,"p_slug"?: string }; Returns: Json
                           },
"shop_check":
{ Args: { "p_order": string }; Returns: boolean
                           },
"shop_left":
{ Args: { "p_item": string,"p_stock": number }; Returns: number
                           },
"shop_public":
{ Args: { "p_org": string }; Returns: boolean
                           },
"shop_public_settings":
{ Args: { "p_org": string }; Returns: Json
                           },
"shop_release_due":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"shop_stock":
{ Args: { "p_org": string }; Returns: {
              "item_id": string,"last_move": string,"product": string,"product_id": string,"reserved": number,"sold": number,"stock": number,"variant": string,"variant_id": string
            }[]
                           },
"site_for_host":
{ Args: { "p_host": string }; Returns: string
                           },
"soft_delete":
{ Args: { "p_id": string,"p_table": unknown }; Returns: boolean
                           },
"system_call":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"take_number":
{ Args: { "p_date": string,"p_kind": string,"p_org": string }; Returns: number
                           },
"ticket_availability":
{ Args: { "p_event": string }; Returns: {
              "remaining": number,"type_id": string
            }[]
                           },
"ticket_event_public":
{ Args: { "p_event": string }; Returns: boolean
                           },
"ticket_live":
{ Args: { "k": Omit<Database["public"]['Tables']["tickets"]['Row'], Database["public"]['Tables']["tickets"]['ComputedFields']> }; Returns: boolean
                           },
"ticket_offer":
{ Args: { "p_code"?: string,"p_event": string,"p_waitlist"?: string }; Returns: {
              "code_applies": boolean,"code_id": string,"currency": string,"description": string,"final_price": number,"hidden": boolean,"members_only": boolean,"name": string,"price": number,"remaining": number,"sales_end": string,"sales_start": string,"tier_id": string,"tier_name": string,"type_id": string,"vat_rate": number
            }[]
                           },
"ticket_offer_for":
{ Args: { "p_code": string,"p_event": string,"p_member": boolean,"p_waitlist": string }; Returns: {
              "code_applies": boolean,"code_id": string,"currency": string,"description": string,"final_price": number,"hidden": boolean,"members_only": boolean,"name": string,"price": number,"remaining": number,"sales_end": string,"sales_start": string,"tier_id": string,"tier_name": string,"type_id": string,"vat_rate": number
            }[]
                           },
"tickets_public":
{ Args: { "p_org": string }; Returns: boolean
                           },
"time_entry_refs_ok":
{ Args: { "p_org": string,"p_shift": string,"p_staff": string }; Returns: boolean
                           },
"user_has_perm":
{ Args: { "p_org": string,"p_perm": string,"p_user": string }; Returns: boolean
                           },
"waitlist_due":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"wiki_access":
{ Args: { "p_page": string }; Returns: {
              "from_page": string,"role_ids": (string)[],"visibility": string
            }[]
                           },
"wiki_has_content":
{ Args: { "p_level": string,"p_page": string }; Returns: boolean
                           },
"wiki_open":
{ Args: { "p_level": string,"p_page": string }; Returns: boolean
                           },
"wiki_outside_file":
{ Args: { "p_file": string,"p_level": string,"p_org": string }; Returns: string
                           },
"wiki_outside_index":
{ Args: { "p_level": string,"p_org": string }; Returns: Json
                           },
"wiki_outside_page":
{ Args: { "p_level": string,"p_org": string,"p_page": string }; Returns: Json
                           },
"wiki_outside_target":
{ Args: { "p_page": string }; Returns: Json
                           },
"wiki_readable":
{ Args: { "p_org": string,"p_page": string }; Returns: boolean
                           },
"worker_command":
{ Args: { "p_url": string }; Returns: string
                           },
"worker_due":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
