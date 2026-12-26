package e2e.keyboard;

import android.content.BroadcastReceiver;
import android.content.ClipDescription;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.inputmethodservice.InputMethodService;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.util.Log;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputContentInfo;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;

/** Puts a picture or a text in the focused field when told to, the way Gboard and others do. */
public class Keyboard extends InputMethodService {
  private final BroadcastReceiver receiver = new BroadcastReceiver() {
    @Override public void onReceive(Context context, Intent intent) {
      String text = intent.getStringExtra("text");
      if (text != null) {
        getCurrentInputConnection().commitText(text, 1);
        return;
      }
      String name = intent.getStringExtra("name");
      ClipDescription description = new ClipDescription(name, new String[] {intent.getStringExtra("mime")});
      String link = intent.getStringExtra("link");
      InputContentInfo content = new InputContentInfo(Uri.parse("content://e2e.keyboard.files/" + name), description, link == null ? null : Uri.parse(link));
      String[] accepted = getCurrentInputEditorInfo().contentMimeTypes;
      boolean taken = getCurrentInputConnection().commitContent(content, InputConnection.INPUT_CONTENT_GRANT_READ_URI_PERMISSION, null);
      Log.i("E2eKeyboard", "field accepts " + Arrays.toString(accepted) + ", taken " + taken);
    }
  };

  @Override public void onCreate() {
    super.onCreate();
    registerReceiver(receiver, new IntentFilter("e2e.keyboard.SEND"), Context.RECEIVER_EXPORTED);
  }

  @Override public void onDestroy() {
    unregisterReceiver(receiver);
    super.onDestroy();
  }

  public static class Files extends ContentProvider {
    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/" + uri.getLastPathSegment().replaceAll(".*\\.", ""); }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
      String name = uri.getLastPathSegment();
      File file = new File(getContext().getCacheDir(), name);
      try (InputStream input = getContext().getAssets().open(name)) {
        java.nio.file.Files.copy(input, file.toPath(), StandardCopyOption.REPLACE_EXISTING);
      } catch (IOException error) {
        throw new FileNotFoundException(name);
      }
      return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri, String[] columns, String where, String[] values, String order) { return null; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String where, String[] values) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String where, String[] whereValues) { return 0; }
  }
}
