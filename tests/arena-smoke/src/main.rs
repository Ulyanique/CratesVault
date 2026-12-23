use adler2::Adler32;

fn main() {
    let mut checksum = Adler32::new();
    checksum.write_slice(b"CrateVault offline Arena smoke test");
    assert_ne!(checksum.checksum(), 0);
    println!("offline build ok: {:08x}", checksum.checksum());
}
