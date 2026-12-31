code segment
s: call p
mov cx, e
mov dx, offset e
jmp far ptr s
p proc
ret
p endp
e = 5
code ends
end s
