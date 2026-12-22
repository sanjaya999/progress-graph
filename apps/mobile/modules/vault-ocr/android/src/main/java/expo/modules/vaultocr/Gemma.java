package expo.modules.vaultocr;

import com.google.ai.edge.litertlm.*;
import java.io.File;
import java.util.Collections;

/** One request owns the engine. No idle model, server, or shared conversation. */
public final class Gemma {
  private Conversation current;
  private volatile boolean cancelled;

  public synchronized void cancel() {
    cancelled = true;
    if (current != null) current.cancelProcess();
  }

  public String run(File model, String prompt, byte[] image) {
    Backend.CPU cpu = new Backend.CPU(2);
    EngineConfig config = new EngineConfig(model.getAbsolutePath(), cpu,
        image == null ? null : cpu, null, 4096, image == null ? null : 1, model.getParent());
    try (Engine engine = new Engine(config)) {
      if (cancelled) return "";
      engine.initialize();
      if (cancelled) return "";
      try (Conversation chat = engine.createConversation(new ConversationConfig())) {
        synchronized (this) {
          if (cancelled) return "";
          current = chat;
        }
        try {
          Contents input = image == null ? Contents.Companion.of(prompt)
              : Contents.Companion.of(new Content.ImageBytes(image), new Content.Text(prompt));
          Message reply = chat.sendMessage(input, Collections.emptyMap());
          StringBuilder answer = new StringBuilder();
          for (Content part : reply.getContents().getContents()) {
            if (part instanceof Content.Text) answer.append(((Content.Text) part).getText());
          }
          return answer.toString().trim();
        } finally {
          synchronized (this) { current = null; }
        }
      }
    }
  }
}
