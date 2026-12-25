fn main() {
    let actual = crc32fast::hash(b"123456789");
    assert_eq!(actual, 0xcbf4_3926);
    println!("offline build ok: {actual:08x}");
}
