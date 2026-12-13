(* How far does .~ reach?  .~f x  should be  (.~f) x . *)
let app f x = .< .~f .~x >.

let tuple a b = .< (.~a, .~b) >.

let lst a = .< [ .~a; 2; 3 ] >.

let m a n = .< match .~(if n > 0 then a else a) with Some v -> .<v>. | None -> .<0>. >.

let () = print_endline "escape ok"
