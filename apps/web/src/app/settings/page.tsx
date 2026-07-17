"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { MessageSquare, Send } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export default function SettingsPage() {
  const [projectId, setProjectId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: "assistant", content: "Hi! I'm your AI assistant. Try: 'Translate this video to Spanish' or 'Generate captions'." },
  ]);
  const [input, setInput] = useState("");

  const chat = useMutation({
    mutationFn: (message: string) =>
      api.post<{ reply: string; intent: string | null; job_id: string | null }>(
        "/api/v1/assistant/chat",
        { project_id: projectId, message, history: messages }
      ),
    onSuccess: (data) => {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.reply },
      ]);
    },
  });

  const sendMessage = () => {
    if (!input.trim() || !projectId) return;
    setMessages((prev) => [...prev, { role: "user", content: input }]);
    chat.mutate(input);
    setInput("");
  };

  return (
    <DashboardLayout>
      <h1 className="text-3xl font-bold text-white">Settings & AI Assistant</h1>

      <Input
        placeholder="Project ID (for assistant commands)"
        value={projectId}
        onChange={(e) => setProjectId(e.target.value)}
        className="mt-4 max-w-md"
      />

      <Card className="mt-8">
        <CardHeader>
          <MessageSquare className="h-6 w-6 text-[#e0234e]" />
          <CardTitle>AI Assistant</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-4 max-h-96 space-y-3 overflow-y-auto">
            {messages.map((msg, i) => (
              <div
                key={i}
                className={`rounded-lg p-3 text-sm ${
                  msg.role === "user" ? "ml-12 bg-[#e0234e]/10 text-white" : "mr-12 bg-[#141414] text-[#ededed]"
                }`}
              >
                {msg.content}
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              placeholder="Ask me to translate, crop, generate captions..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && sendMessage()}
            />
            <Button onClick={sendMessage} disabled={chat.isPending}>
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </DashboardLayout>
  );
}
