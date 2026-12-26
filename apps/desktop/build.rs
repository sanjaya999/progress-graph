fn main() {
    // The window, the task bar and the file itself use the first icon of the program.
    #[cfg(windows)]
    {
        println!("cargo:rerun-if-changed=assets/icon.ico");
        winresource::WindowsResource::new().set_icon("assets/icon.ico").compile().expect("Icon");
    }
}
