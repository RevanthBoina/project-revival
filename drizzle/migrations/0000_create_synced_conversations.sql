CREATE TABLE public.conversations (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  id text NOT NULL,
  title text NOT NULL DEFAULT 'New chat',
  created_at_ms bigint NOT NULL,
  updated_at_ms bigint NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX conversations_user_updated_idx ON public.conversations (user_id, updated_at_ms DESC, id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conversations TO authenticated;
GRANT ALL ON public.conversations TO service_role;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read conversations" ON public.conversations FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Owners add conversations" ON public.conversations FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Owners change conversations" ON public.conversations FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Owners delete conversations" ON public.conversations FOR DELETE TO authenticated USING (user_id = (select auth.uid()));

CREATE TABLE public.messages (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  id text NOT NULL,
  conversation_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'complete' CHECK (status IN ('complete', 'failed')),
  created_at_ms bigint NOT NULL,
  position integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, conversation_id) REFERENCES public.conversations (user_id, id) ON DELETE CASCADE
);
CREATE INDEX messages_conversation_idx ON public.messages (user_id, conversation_id, position);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.messages TO authenticated;
GRANT ALL ON public.messages TO service_role;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read messages" ON public.messages FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Owners add messages" ON public.messages FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Owners change messages" ON public.messages FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Owners delete messages" ON public.messages FOR DELETE TO authenticated USING (user_id = (select auth.uid()));