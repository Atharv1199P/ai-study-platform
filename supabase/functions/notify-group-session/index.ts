// @ts-nocheck
import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { Resend } from "https://esm.sh/resend@2.0.0";

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
};

interface RequestBody {
    topic: string;
    startTime: string;
    formattedTime?: string;
    groupId: string;
    groupName: string;
}

serve(async (req: Request) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    try {
        const { topic, startTime, formattedTime, groupId, groupName } = await req.json() as RequestBody;

        const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
        const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
        const resendApiKey = Deno.env.get("RESEND_API_KEY");

        if (!resendApiKey) {
            throw new Error("Missing RESEND_API_KEY");
        }

        const supabase = createClient(supabaseUrl, supabaseServiceKey);
        const resend = new Resend(resendApiKey);

        // 1. Get all group members
        const { data: members, error: membersError } = await supabase
            .from("group_members")
            .select("user_id")
            .eq("group_id", groupId);

        if (membersError) throw membersError;
        if (!members || members.length === 0) {
            return new Response(JSON.stringify({ message: "No members to notify" }), {
                headers: { ...corsHeaders, "Content-Type": "application/json" },
                status: 200,
            });
        }

        // 2. Get emails for these users
        // Using Promise.all to fetch users in parallel (not efficient for huge groups, but fine for prototype)
        const userPromises = members.map(async (member: { user_id: string }) => {
            const { data: { user }, error } = await supabase.auth.admin.getUserById(member.user_id);
            if (error || !user || !user.email) return null;
            return user.email;
        });

        const emails = (await Promise.all(userPromises)).filter((email: string | null): email is string => !!email);

        // Remove duplicates
        const uniqueEmails = [...new Set(emails)] as string[];

        if (uniqueEmails.length === 0) {
            return new Response(JSON.stringify({ message: "No valid emails found" }), {
                headers: { ...corsHeaders, "Content-Type": "application/json" },
                status: 200,
            });
        }

        // 3. Send Emails
        // Resend supports batch sending or single send with bcc.
        // Recommended: Send individually or in batches to avoid exposing emails in TO/CC if we care about privacy (we use bcc here for simplicity or loop)
        // Free tier Resend limit is low, so we should be careful. 
        // We'll use a loop to send individual emails to ensure personalization if needed, 
        // OR just use 'bcc' if the list is small. Resend 'to' field is required.

        // Using a loop for reliable delivery
        const emailResults = await Promise.all(
            uniqueEmails.map((email) =>
                resend.emails.send({
                    from: "Study Group <noreply@resend.dev>", // User needs to configure this domain in Resend
                    to: email,
                    subject: `New Session: ${topic}`,
                    html: `
                  <h1>New Study Session Scheduled!</h1>
                  <p>A new live session <strong>"${topic}"</strong> has been scheduled in <strong>${groupName}</strong>.</p>
                  <p><strong>Time:</strong> ${formattedTime || new Date(startTime).toLocaleString()}</p>
                  <p>Join instantly!</p>
                  <p></p>
                `,
                })
            )
        );

        return new Response(
            JSON.stringify({ success: true, count: uniqueEmails.length, results: emailResults }),
            {
                headers: { ...corsHeaders, "Content-Type": "application/json" },
                status: 200,
            }
        );
    } catch (error: any) {
        const message = error instanceof Error ? error.message : String(error);
        return new Response(JSON.stringify({ error: message }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
            status: 400,
        });
    }
});
